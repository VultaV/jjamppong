//! QA correlation only. Reserved buffer addresses are distinct from DRED
//! backing heap names. Keep all matching CPU lifetimes, including reused VAs.
//! No COM owners, queue calls, per-tile work or locks in the removal reader.
use std::sync::{OnceLock, atomic::{AtomicU64, Ordering::Relaxed}};

static EVENTS: History<4096> = History::new();
const PRINT_LIMIT: usize = 16;

#[derive(Clone, Copy)]
enum Event {
    Created { id: u64, us: u64, base: u64, width: u64, chunk: u64 },
    OwnerDropped { id: u64, us: u64 },
}

struct History<const N: usize> {
    next: AtomicU64,
    slots: [OnceLock<Event>; N],
}

impl<const N: usize> History<N> {
    const fn new() -> Self {
        Self { next: AtomicU64::new(0), slots: [const { OnceLock::new() }; N] }
    }

    fn add(&self, event: Event) {
        let i = self.next.fetch_add(1, Relaxed);
        if i < N as u64 {
            // No other producer can write to this slot. Never recycle.
            let _ = self.slots[i as usize].set(event);
        }
    }

    fn describe(&self, va: u64) -> String {
        use std::fmt::Write;
        let issued = self.next.load(Relaxed);
        if issued == 0 {
            return String::new();
        }
        let count = issued.min(N as u64) as usize;
        let mut holes = 0;
        let mut invalid = 0;
        let mut hits = 0;
        let mut rows = String::new();
        // Snapshot each published value once. An unfinished slot stays unknown.
        let mut events = Vec::with_capacity(count);
        for slot in &self.slots[..count] {
            if let Some(event) = slot.get() {
                events.push(*event);
            } else {
                holes += 1;
            }
        }
        for &event in &events {
            let Event::Created { id, us, base, width, chunk } = event else { continue };
            if base == 0 || width == 0 || chunk == 0 || width % chunk != 0
                || base.checked_add(width - 1).is_none()
            {
                invalid += 1;
                continue;
            }
            let Some(offset) = va.checked_sub(base).filter(|&v| v < width) else { continue };
            hits += 1;
            if hits > PRINT_LIMIT {
                continue;
            }
            let dropped = events.iter().find_map(|e| match *e {
                Event::OwnerDropped { id: seen, us } if seen == id => Some(us),
                _ => None,
            });
            // id:base:width:chunk_bytes:chunk_index:byte_in_chunk:created_us:owner_drop_us
            let _ = write!(rows, "{}{id}:{base:#x}:{width}:{chunk}:{}:{}:{us}:{}",
                if hits == 1 { "" } else { "," }, offset / chunk, offset % chunk,
                dropped.map_or_else(|| "-".to_string(), |v| v.to_string()));
        }
        format!("; Jjamppong structure VA v1 issued={issued} holes={holes} overflow={} invalid={invalid} hits={hits} omitted={} rows=[{rows}]",
            issued - count as u64, hits.saturating_sub(PRINT_LIMIT))
    }
}

// Sparse::new can run before the tile journal's first Take. Use its same
// opt-in at construction instead of requiring an already initialized log.
pub(super) fn enabled() -> bool {
    static ACTIVE: OnceLock<bool> = OnceLock::new();
    *ACTIVE.get_or_init(|| std::env::var("JJAM_TILE_LOG").as_deref() == Ok("1"))
}

pub(super) fn created(id: u64, base: u64, width: u64, chunk: u64) {
    EVENTS.add(Event::Created { id, us: crate::host::now_us(), base, width, chunk });
}

// Final Sparse owner only. Neither NULL submission nor GPU completion.
pub(super) fn owner_dropped(id: u64) {
    EVENTS.add(Event::OwnerDropped { id, us: crate::host::now_us() });
}

pub(crate) fn describe(va: u64) -> String {
    EVENTS.describe(va)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(id: u64) -> Event {
        Event::Created { id, us: 10 + id, base: 0x10000, width: 131072, chunk: 65536 }
    }

    #[test]
    fn half_open_structure_va_and_chunk_coordinate() {
        let h = History::<2>::new();
        assert!(h.describe(0).is_empty());
        h.add(record(0));
        assert!(h.describe(0xffff).contains("hits=0 "));
        assert!(h.describe(0x10000).contains("rows=[0:0x10000:131072:65536:0:0:10:-]"));
        assert!(h.describe(0x2ffff).contains(":1:65535:10:-]"));
        assert!(h.describe(0x30000).contains("hits=0 "));
    }

    #[test]
    fn reused_va_preserves_distinct_owners_and_cpu_drop_time() {
        let h = History::<4>::new();
        h.add(record(3));
        h.add(Event::OwnerDropped { id: 3, us: 14 });
        h.add(record(7));
        let s = h.describe(0x28000);
        assert!(s.contains("hits=2 omitted=0 rows=[3:0x10000:131072:65536:1:32768:13:14,7:0x10000:131072:65536:1:32768:17:-]"));
    }

    #[test]
    fn partial_snapshot_does_not_wait_or_claim_complete_history() {
        let h = History::<3>::new();
        h.next.fetch_add(1, Relaxed);
        h.add(record(3));
        h.add(Event::Created { id: 4, us: 1, base: u64::MAX, width: 2, chunk: 1 });
        h.add(record(5));
        assert!(h.describe(0x10000).contains("issued=4 holes=1 overflow=1 invalid=1 hits=1"));
    }

    #[test]
    fn excessive_matches_are_counted_and_bounded() {
        let h = History::<20>::new();
        for id in 0..20 {
            h.add(record(id));
        }
        let s = h.describe(0x20000);
        assert!(s.contains("hits=20 omitted=4"));
        assert_eq!(s.matches(":0x10000:").count(), PRINT_LIMIT);
    }
}
