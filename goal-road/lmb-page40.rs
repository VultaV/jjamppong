// Trial 40: the texture paging fences are separate from graphics, compute,
// copy and tile fences. Keep the wait serial only for successful queue.Wait.
// Production queues live as long as the device. Never log COM addresses.
const PAGE40_QUEUES: usize = 4;
const PAGE40_SCAN: usize = 512;
const PAGE40_LIMIT: usize = 64;
struct Page40Slot {
    key: std::sync::atomic::AtomicUsize,
    count: AtomicU64,
}
impl Page40Slot {
    const fn empty() -> Self {
        Self { key: std::sync::atomic::AtomicUsize::new(0), count: AtomicU64::new(0) }
    }
}
static PAGE40: [Page40Slot; PAGE40_QUEUES] = [const { Page40Slot::empty() }; PAGE40_QUEUES];

// Writers already hold PAGING in gate(). Slots are never reassigned. No
// compare/exchange loop, allocation or lock on the hot submission path.
fn page40_add(slots: &[Page40Slot], key: usize, ordinals: &mut [u64; PAGE40_QUEUES]) {
    for (i, slot) in slots.iter().enumerate() {
        let k = slot.key.load(Ordering::Relaxed);
        if k == 0 || k == key {
            if k == 0 { slot.key.store(key, Ordering::Release); }
            let next = slot.count.load(Ordering::Relaxed).saturating_add(1);
            ordinals[i] = next;
            slot.count.store(next, Ordering::Release);
            break;
        }
    }
}
fn page40_record(key: usize, ordinals: &mut [u64; PAGE40_QUEUES]) {
    page40_add(&PAGE40, key, ordinals);
}
fn page40_find(slots: &[Page40Slot], key: usize) -> (Option<usize>, u64) {
    for (i, slot) in slots.iter().enumerate() {
        let k = slot.key.load(Ordering::Acquire);
        if k == 0 { return (None, 0); }
        if k == key { return (Some(i), slot.count.load(Ordering::Acquire)); }
    }
    (None, u64::MAX)
}
// Counters sampled independently. A serial after a submission rules out
// a wait as an antecedent. Earlier serials alone do not prove causality.
pub(crate) fn page40_snapshot(queue: &ID3D12CommandQueue) -> [u64; 3] {
    [ASYNC_COUNTS[0].load(Ordering::Relaxed), page40_find(&PAGE40, queue.as_raw() as usize).1,
     PENDING.load(Ordering::Acquire)]
}

#[derive(Default)]
struct Page40Tally {
    reached: usize,
    behind: usize,
    invalid: usize,
    first: (u64, u64, u64),
}
impl Page40Tally {
    fn add(&mut self, ordinal: u64, wanted: u64, done: u64) {
        if ordinal == 0 || ordinal == u64::MAX || wanted == 0 || wanted == u64::MAX || done == u64::MAX {
            self.invalid += 1;
        } else if done >= wanted {
            self.reached += 1;
        } else {
            self.behind += 1;
            if self.first.0 == 0 || ordinal < self.first.0 {
                self.first = (ordinal, wanted, done);
            }
        }
    }
}

pub(crate) fn page40_slow(queue: &ID3D12CommandQueue, target: u64) {
    // This is only called at slow/timeout, outside the host's submission
    // and relay locks. Never wait for the paging lock. Copy a bounded number
    // of references and drop the lock before querying any fence completion.
    let key = queue.as_raw() as usize;
    let mut refs = Vec::with_capacity(PAGE40_LIMIT);
    let mut seen = 0usize;
    let mut truncated = false;
    let (state, counts) = match PAGING.try_lock() {
        Ok(p) => {
            let counts = page40_snapshot(queue);
            let (index, waits) = page40_find(&PAGE40, key);
            if waits == u64::MAX {
                ("overflow", counts)
            } else {
                for e in p.pending.iter().take(PAGE40_SCAN) {
                    if refs.len() == PAGE40_LIMIT { break; }
                    seen += 1;
                    if e.waited.contains(&key) {
                        let ordinal = index.map_or(0, |i| e.page40_ordinal[i]);
                        refs.push((ordinal, e.value, e.fence.clone()));
                    }
                }
                truncated = seen < p.pending.len();
                ("sampled", counts)
            }
        }
        Err(std::sync::TryLockError::WouldBlock) => ("busy", page40_snapshot(queue)),
        Err(std::sync::TryLockError::Poisoned(e)) => {
            drop(e);
            ("poisoned", page40_snapshot(queue))
        }
    };
    let mut tally = Page40Tally::default();
    for (ordinal, wanted, fence) in &refs {
        // SAFETY: a plain query using a retained reference. A reused fence
        // with a later value has necessarily reached this earlier serial.
        let done = unsafe { fence.GetCompletedValue() };
        tally.add(*ordinal, *wanted, done);
    }
    let [enqueued, waits, published] = counts;
    let (ordinal, wanted, done) = tally.first;
    tracing::warn!(
        "Jjamppong LMB paging v1 target={} state={} enqueued={} waits={} published={} seen={} matched={} reached={} behind={} invalid={} truncated={} ordinal={} wanted={} done={}",
        target, state, enqueued, waits, published, seen, refs.len(), tally.reached, tally.behind,
        tally.invalid, u8::from(truncated), ordinal, wanted, done
    );
}

#[cfg(test)]
mod page40_tests {
    use super::*;
    #[test]
    fn page40_queue_serials_stay_distinct_and_saturate() {
        let slots = [const { Page40Slot::empty() }; PAGE40_QUEUES];
        let mut tags = [0; PAGE40_QUEUES];
        assert_eq!(page40_find(&slots, 8), (None, 0));
        for k in [1, 2, 1, 3, 4, 5] { page40_add(&slots, k, &mut tags); }
        assert_eq!(tags, [2, 1, 1, 1]);
        assert_eq!(page40_find(&slots, 5), (None, u64::MAX));
        assert_eq!(page40_find(&slots, 1), (Some(0), 2));
        assert_eq!(page40_find(&slots, 4), (Some(3), 1));
        slots[0].count.store(u64::MAX, Ordering::Release);
        page40_add(&slots, 1, &mut tags);
        assert_eq!(tags[0], u64::MAX);
    }
    #[test]
    fn page40_no_sentinel_as_success_or_pending_and_select_earliest() {
        let mut t = Page40Tally::default();
        for (n, w, d) in [(5, 6, 6), (1, 9, u64::MAX), (7, 6, 4), (2, 8, 4), (0, 5, 2),
                          (4, u64::MAX, 0), (8, 6, 7), (9, 42, 40)] {
            t.add(n, w, d);
        }
        assert_eq!((t.reached, t.behind, t.invalid), (2, 3, 3));
        assert_eq!(t.first, (2, 8, 4));
    }
}
