//! Optional bounded CPU journal for fixed RT heap ownership.
//! Keys are DRED heap generations, never GPU addresses or COM references.
//! A plan precedes the queue call. "Sent" says only that the host call returned.
use std::sync::{Mutex, OnceLock, atomic::{AtomicU64, Ordering::Relaxed}};

// QA only. The previous ring wrapped 20789 entries before the first
// world failure. 32768 rows cost 3.25 MiB plus metadata while enabled.
const LIMIT: usize = 32768;
type Row = [u64; 13];
struct Ring {
    slots: Box<[Row]>,
    writes: u64,
}
struct Journal {
    ring: Mutex<Ring>,
    missed: AtomicU64,
}
impl Journal {
    fn new(capacity: usize) -> Self {
        assert!(capacity > 0);
        Self {
            ring: Mutex::new(Ring { slots: vec![[0; 13]; capacity].into_boxed_slice(), writes: 0 }),
            missed: AtomicU64::new(0),
        }
    }
    fn record(&self, fill: impl FnOnce() -> Row) {
        let Ok(mut r) = self.ring.try_lock() else {
            self.missed.fetch_add(1, Relaxed);
            return;
        };
        let mut row = fill();
        let at = (r.writes % r.slots.len() as u64) as usize;
        r.writes += 1;
        row[0] = r.writes;
        r.slots[at] = row;
    }
    fn snapshot(&self) -> Option<(u64, u64, Vec<Row>)> {
        let r = self.ring.try_lock().ok()?;
        let size = r.slots.len() as u64;
        let start = r.writes.saturating_sub(size);
        let rows = (start..r.writes).map(|i| r.slots[(i % size) as usize]).collect();
        Some((start, self.missed.load(Relaxed), rows))
    }
}
static LOG: OnceLock<Option<Journal>> = OnceLock::new();

#[repr(u64)]
#[derive(Clone, Copy)]
pub(crate) enum Event {
    Take = 1, MapPlan, Idle, Reuse, Cancel, IdleNull, DeadNull,
    Returned, Released, MapSent, NullSent, EarlyNull, Abandoned,
    RefitConflict,
}

// Non-initializing read only. A returned pool tile has already called note().
pub(crate) fn active() -> bool { matches!(LOG.get(), Some(Some(_))) }

pub(crate) fn note(event: Event, key: [u64; 4], buffer: u64, chunk: u32, class: usize) {
    let Some(log) = LOG.get_or_init(|| {
        (std::env::var("JJAM_TILE_LOG").as_deref() == Ok("1")).then(|| Journal::new(LIMIT))
    }) else { return };
    log.record(|| {
        let finished = crate::host::finished();
        let started = crate::host::started();
        [0, crate::host::now_us(), crate::queue::presented(), started, finished,
            event as u64, key[0], key[1], key[2], key[3], buffer, u64::from(chunk), class as u64]
    });
}

// Called inside the removal reporter's once-only section. No driver calls,
// resource references, or journal locks during formatting and error output.
pub(crate) fn dump() {
    let Some(Some(log)) = LOG.get() else { return };
    let Some((wrapped, missed, rows)) = log.snapshot() else {
        tracing::error!("Jjamppong tile v2 unavailable");
        return;
    };
    tracing::error!("Jjamppong tile v2 start count={} wrapped={} missed={}", rows.len(), wrapped, missed);
    for chunk in rows.chunks(12) {
        tracing::error!("Jjamppong tile v2 rows={:?}", chunk);
    }
    tracing::error!("Jjamppong tile v2 end count={}", rows.len());
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn jjam_tile_wrap_order_no_partial_tails() {
        let j = Journal::new(3);
        assert_eq!(j.snapshot(), Some((0,0,vec![])));
        for n in 1..=8 { j.record(|| [n * 101; 13]); }
        let (wrapped, missed, rows) = j.snapshot().unwrap();
        assert_eq!((wrapped,missed,rows.len()),(5,0,3));
        assert_eq!(rows.iter().map(|r| (r[0],r[12])).collect::<Vec<_>>(),[(6,606),(7,707),(8,808)]);
        j.record(|| [999; 13]);
        assert_eq!(rows[0][12],606);
    }
    #[test]
    fn jjam_tile_never_waits_for_writer() {
        let j = Journal::new(1);
        let owner = j.ring.lock().unwrap();
        j.record(|| panic!("must not evaluate under contention"));
        assert!(j.snapshot().is_none());
        drop(owner);
        assert_eq!(j.snapshot(),Some((0,1,vec![])));
    }
    #[test]
    fn jjam_tile_parallel_accounting() {
        let j = Journal::new(16);
        std::thread::scope(|s| {
            for i in 1..=4 {
                let j = &j;
                s.spawn(move || for _ in 0..1000 { j.record(|| [i; 13]); });
            }
        });
        let (wrapped,missed,rows) = j.snapshot().unwrap();
        assert_eq!(wrapped + missed + rows.len() as u64, 4000);
        for (i,row) in rows.iter().enumerate() {
            assert_eq!(row[0],wrapped+i as u64+1);
            assert!(row[1..].iter().all(|v| *v==row[1]));
        }
    }
}
