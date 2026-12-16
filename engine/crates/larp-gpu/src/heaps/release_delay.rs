//! Experimental extra lifetime for detached, empty fixed tile heaps only.
//! Existing tile unmapping, submission fences and pool reuse are unchanged.
//! This is not a fence. Do not use this to authorize early tile reclamation.
use super::{FIXED_TILE_HEAP, Heap, Kind, ledger::{mark, Step}};
use std::sync::{
    Mutex, OnceLock,
    atomic::{AtomicU64, Ordering::Relaxed},
};

const MAX: usize = 48;
const BYTES: u64 = 192 << 20;
const MIN_SLACK: u64 = 512 << 20;
const PRESENTS: u64 = 2;

struct Entry<T> {
    item: T,
    start: u64,
    frame: u64,
    size: u64,
}
struct Pending<T> {
    rows: Vec<Entry<T>>,
    draining: usize,
    bytes: u64, // includes any object currently being released outside the lock
    accepted: u64,
    drained: u64,
    peak: u64,
    full: u64,
    pressure: u64,
    stale: u64,
}
impl<T> Pending<T> {
    const fn new() -> Self {
        Self {
            rows: Vec::new(),
            draining: 0,
            bytes: 0,
            accepted: 0,
            drained: 0,
            peak: 0,
            full: 0,
            pressure: 0,
            stale: 0,
        }
    }
    fn offer(&mut self, e: Entry<T>, slack: Option<u64>) -> Option<T> {
        if self.rows.len() + self.draining >= MAX || !(1..=BYTES - self.bytes).contains(&e.size) {
            self.full += 1;
        } else if let Some(remaining) = slack {
            if remaining >= MIN_SLACK + self.bytes + e.size {
                self.bytes += e.size;
                self.accepted += 1;
                self.peak = self.peak.max(self.bytes);
                self.rows.push(e);
                return None;
            }
            self.pressure += 1;
        } else {
            self.stale += 1;
        }
        Some(e.item)
    }
    fn ready(&mut self, done: u64, frame: u64) -> Option<Entry<T>> {
        let idx = self
            .rows
            .iter()
            .position(|e| done >= e.start && frame.saturating_sub(e.frame) >= PRESENTS)?;
        self.draining += 1;
        Some(self.rows.swap_remove(idx))
    }
    fn released(&mut self, size: u64) {
        self.draining -= 1;
        self.bytes -= size;
        self.drained += 1;
    }
}

static PENDING: Mutex<Pending<Heap>> = Mutex::new(Pending::new());
static BUSY: AtomicU64 = AtomicU64::new(0);
fn enabled() -> bool {
    static ACTIVE: OnceLock<bool> = OnceLock::new();
    *ACTIVE.get_or_init(|| std::env::var("JJAM_RT_DETACH_HOLD").as_deref() == Ok("1"))
}

// Called after removal from the pool under its lock and after dropping that lock.
// Fresh cached headroom only. Neither a DXGI query nor a fence wait here.
pub(super) fn offer(heap: Heap) -> Option<Heap> {
    if heap.size != FIXED_TILE_HEAP { return Some(heap); }
    let g = heap.generation;
    if !enabled() { mark(g, Step::Off, [0; 2]); return Some(heap); }
    if !heap.empty() {
        mark(g, Step::Nonempty, [0; 2]);
        return Some(heap);
    }
    let slack = crate::cardmem::rt_idle_slack();
    let start = crate::host::started();
    let frame = crate::queue::presented();
    let Ok(mut q) = PENDING.try_lock() else {
        BUSY.fetch_add(1, Relaxed);
        mark(g, Step::Busy, [start, frame]);
        return Some(heap);
    };
    let prior = (q.full, q.stale);
    let outcome = q.offer(
        Entry {
            size: heap.size,
            item: heap,
            start,
            frame,
        },
        slack,
    );
    let step = if outcome.is_none() { Step::Held }
        else if q.full != prior.0 { Step::Full }
        else if q.stale != prior.1 { Step::Stale }
        else { Step::Pressure };
    // Publish while we still own the queue. No formatting or I/O inside this lock.
    mark(g, step, [start, frame]);
    outcome
}

pub(crate) fn drain(done: u64) {
    if !enabled() {
        return;
    }
    let frame = crate::queue::presented();
    for _ in 0..MAX {
        let row = {
            let Ok(mut q) = PENDING.try_lock() else { break };
            q.ready(done, frame)
        };
        let Some(e) = row else { break };
        // Preserve the original accounting and the release-generation marker.
        mark(e.item.generation, Step::Drain, [done, frame]);
        super::release(Kind::CardTilesFixed, Some(e.item));
        PENDING
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .released(e.size);
    }
}

pub(crate) fn report() {
    if !enabled() {
        return;
    }
    let Ok(q) = PENDING.try_lock() else { return };
    let row = (
        q.accepted,
        q.drained,
        q.rows.len(),
        q.draining,
        q.bytes,
        q.peak,
        q.full,
        q.pressure,
        q.stale,
    );
    drop(q);
    tracing::info!(
        "Jjamppong fixed hold v1 accepted={} released={} waiting={} draining={} bytes={} peak={} full={} pressure={} stale={} busy={}",
        row.0,
        row.1,
        row.2,
        row.3,
        row.4,
        row.5,
        row.6,
        row.7,
        row.8,
        BUSY.load(Relaxed)
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    fn row(n: usize) -> Entry<usize> {
        Entry {
            item: n,
            size: 4 << 20,
            start: 8137,
            frame: 1866,
        }
    }
    #[test]
    fn hold_requires_both_gates_and_does_not_wrap_backwards() {
        let mut q = Pending::new();
        assert!(q.offer(row(45), Some(1 << 30)).is_none());
        assert!(q.ready(8132, 1868).is_none());
        assert!(q.ready(8137, 1867).is_none());
        assert!(q.ready(8137, 0).is_none());
        let e = q.ready(8137, 1868).unwrap();
        assert_eq!(e.item, 45);
        assert!(q.ready(8138, 1869).is_none());
        q.released(e.size);
        assert_eq!((q.bytes, q.draining, q.drained), (0, 0, 1));
    }
    #[test]
    fn no_admission_without_cached_slack_or_under_pressure() {
        let mut q = Pending::new();
        assert_eq!(q.offer(row(1), None), Some(1));
        assert_eq!(q.offer(row(2), Some(MIN_SLACK)), Some(2));
        assert_eq!(q.offer(row(3), Some(MIN_SLACK + (4 << 20))), None);
        assert_eq!(q.offer(row(4), Some(MIN_SLACK + (4 << 20))), Some(4));
        assert_eq!((q.stale, q.pressure, q.accepted), (1, 2, 1));
    }
    #[test]
    fn saturated_drain_is_still_charged_and_never_displaces_older_entries() {
        let mut q = Pending::new();
        for n in 0..48 {
            assert!(q.offer(row(n), Some(1 << 30)).is_none());
        }
        let e = q.ready(8137, 1868).unwrap();
        assert_eq!(q.offer(row(48), Some(1 << 30)), Some(48));
        assert_eq!((q.peak, q.bytes, q.full), (BYTES, BYTES, 1));
        q.released(e.size);
        assert!(q.offer(row(49), Some(1 << 30)).is_none());
        let mut ids = vec![e.item];
        while let Some(e) = q.ready(8137, 1868) {
            ids.push(e.item);
            q.released(e.size);
        }
        ids.sort_unstable();
        assert_eq!(ids, (0..48).chain([49]).collect::<Vec<_>>());
        assert_eq!((q.bytes, q.accepted, q.drained), (0, 49, 49));
    }
    #[test]
    fn byte_limit_and_later_eligible_entry_do_not_depend_on_head_order() {
        let mut q = Pending::new();
        assert!(
            q.offer(
                Entry {
                    start: 8188,
                    size: BYTES - (4 << 20),
                    ..row(0)
                },
                Some(1 << 30)
            )
            .is_none()
        );
        assert!(q.offer(row(1), Some(1 << 30)).is_none());
        assert_eq!(q.offer(row(2), Some(1 << 30)), Some(2));
        let e = q.ready(8138, 1868).unwrap();
        assert_eq!(e.item, 1);
        q.released(e.size);
        assert_eq!(q.rows.len(), 1);
    }
}
