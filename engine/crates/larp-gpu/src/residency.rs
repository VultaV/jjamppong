//! Asynchronous paging for committed, read-only textures.
//! Adapted from iPixzl/larp, a0267cf.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use windows::Win32::Graphics::Direct3D12::*;
use windows::core::Interface;

// Committed read-only textures can be created before paging completes.
// Submitted lists wait on the GPU. A descriptor rewritten in place may
// already be visible to an earlier list, so its writer waits on the CPU.
// Placed resources stay under their heap's existing residency policy.

struct PagingFence {
    fence: ID3D12Fence,
    value: u64,
}

/// Keep the resource alive until its fence signals. Record a wait only
/// once per queue, even across concurrent command list submissions.
struct Pending {
    resource: ID3D12Resource,
    fence: ID3D12Fence,
    value: u64,
    waited: Vec<usize>,
    page40_ordinal: [u64; PAGE40_QUEUES],
}

struct Paging {
    /// Fences whose last signal came, for the next enqueue (one fence per
    /// enqueue in flight: the paging queue need not signal them in order).
    free: Vec<PagingFence>,
    pending: Vec<Pending>,
}

// VODKA owns one device for the lifetime of the process.
static DEVICE: OnceLock<Option<ID3D12Device3>> = OnceLock::new();
static PAGING: Mutex<Paging> = Mutex::new(Paging {
    free: Vec::new(),
    pending: Vec::new(),
});

/// Entries in [`Paging::pending`]: 0 lets [`gate`] and [`settle`] go by
/// without the lock.
static PENDING: AtomicU64 = AtomicU64::new(0);

/// Textures made resident asynchronously, enqueues refused, CPU waits in
/// [`settle`], queue waits put by [`gate`].
static ASYNC_COUNTS: [AtomicU64; 4] = [const { AtomicU64::new(0) }; 4];

fn paging() -> std::sync::MutexGuard<'static, Paging> {
    PAGING.lock().unwrap_or_else(|e| e.into_inner())
}

/// A resource created with CREATE_NOT_RESIDENT must be enqueued before
/// publication. Older drivers keep the resident creation path.
pub(crate) fn texture_heap_flag(device: &ID3D12Device) -> D3D12_HEAP_FLAGS {
    let paging = DEVICE.get_or_init(|| {
        if !crate::perf_flags::async_resident() {
            return None;
        }
        device
            .cast::<ID3D12Device3>()
            .map_err(|err| {
                tracing::info!(%err, "ID3D12Device3 unavailable, using synchronous texture residency");
            })
            .ok()
    });
    if paging.is_some() {
        D3D12_HEAP_FLAG_CREATE_NOT_RESIDENT
    } else {
        D3D12_HEAP_FLAG_NONE
    }
}

/// Hands `resource`, created not resident ([`texture_heap_flag`]), to the
/// paging queue. `false` where that was refused: the caller lets it go and
/// creates it resident, as before.
pub(crate) fn enqueue(device: &ID3D12Device, resource: &ID3D12Resource) -> bool {
    let Ok(pageable) = resource.cast::<ID3D12Pageable>() else {
        return false;
    };
    let Some(Some(paging_device)) = DEVICE.get() else {
        return false;
    };
    // Creation and enqueue can enter the driver. Keep them out of the lock
    // used by queue submission. The caller has yet to publish the texture.
    let free = paging().free.pop();
    let mut f = match free {
        Some(f) => f,
        // SAFETY: a plain creation.
        None => match unsafe { device.CreateFence::<ID3D12Fence>(0, D3D12_FENCE_FLAG_NONE) } {
            Ok(fence) => PagingFence { fence, value: 0 },
            Err(_) => {
                ASYNC_COUNTS[1].fetch_add(1, Ordering::Relaxed);
                return false;
            }
        },
    };
    let value = f.value + 1;
    // SAFETY: a live pageable of the device and a fence of ours, used by
    // this enqueue alone; the paging queue signals `value` once it is resident.
    let asked = unsafe { paging_device.EnqueueMakeResident(D3D12_RESIDENCY_FLAG_NONE, &[Some(pageable)], &f.fence, value) };
    let mut p = paging();
    if let Err(e) = asked {
        p.free.push(f);
        ASYNC_COUNTS[1].fetch_add(1, Ordering::Relaxed);
        static SAID: AtomicBool = AtomicBool::new(false);
        if !SAID.swap(true, Ordering::Relaxed) {
            tracing::info!(error = %e, "residency: EnqueueMakeResident refused; that texture made resident at its creation (said once)");
        }
        return false;
    }
    f.value = value;
    p.pending.push(Pending {
        resource: resource.clone(),
        fence: f.fence,
        value,
        waited: Vec::new(),
        page40_ordinal: [0; PAGE40_QUEUES],
    });
    PENDING.store(p.pending.len() as u64, Ordering::Release);
    ASYNC_COUNTS[0].fetch_add(1, Ordering::Relaxed);
    true
}

/// Takes the entries whose fence came out of the table, their fences back
/// for the next enqueues.
fn prune(p: &mut Paging, retired: &mut Vec<ID3D12Resource>) {
    let mut i = 0;
    while i < p.pending.len() {
        // SAFETY: a plain query (`u64::MAX` once the device is removed).
        if unsafe { p.pending[i].fence.GetCompletedValue() } >= p.pending[i].value {
            let done = p.pending.swap_remove(i);
            retired.push(done.resource);
            p.free.push(PagingFence {
                fence: done.fence,
                value: done.value,
            });
        } else {
            i += 1;
        }
    }
    PENDING.store(p.pending.len() as u64, Ordering::Release);
}

/// Submit a host command list batch behind pending texture paging work.
///
/// # Safety
/// The lists must be closed, valid for this queue, and their resources
/// kept alive until the GPU completes the batch.
pub(crate) unsafe fn execute(queue: &ID3D12CommandQueue, lists: &[Option<ID3D12CommandList>]) {
    gate(queue);
    // SAFETY: the caller meets ExecuteCommandLists' requirements.
    unsafe { queue.ExecuteCommandLists(lists) };
}

fn gate(queue: &ID3D12CommandQueue) {
    if PENDING.load(Ordering::Acquire) == 0 {
        return;
    }
    let mut retired = Vec::new(); // Release COM references outside the paging lock.
    let key = queue.as_raw() as usize;
    let mut p = paging();
    prune(&mut p, &mut retired);
    let mut fallback = Vec::new();
    for e in &mut p.pending {
        if e.waited.contains(&key) {
            continue;
        }
        // SAFETY: our queue and a fence of ours.
        match unsafe { queue.Wait(&e.fence, e.value) } {
            Ok(()) => {
                e.waited.push(key);
                page40_record(key, &mut e.page40_ordinal);
                ASYNC_COUNTS[3].fetch_add(1, Ordering::Relaxed);
            }
            Err(err) => {
                // Never submit a reference to memory that is still being paged in.
                fallback.push((e.fence.clone(), e.value));
                static SAID: AtomicBool = AtomicBool::new(false);
                if !SAID.swap(true, Ordering::Relaxed) {
                    tracing::warn!(error = %err, "residency: a queue could not be told to wait for a texture's residency (said once)");
                }
            }
        }
    }
    drop(p);
    for (fence, value) in fallback {
        wait_for(&fence, value);
    }
}

/// Before a view of `resource` is written where a list already sent may
/// read it: waits (on this thread) until the resource is resident, if its
/// residency is still pending.
pub(crate) fn settle(resource: &ID3D12Resource) {
    if PENDING.load(Ordering::Acquire) == 0 {
        return;
    }
    let mut retired = Vec::new();
    let key = resource.as_raw() as usize;
    let wait = {
        let mut p = paging();
        prune(&mut p, &mut retired);
        p.pending
            .iter()
            .find(|e| e.resource.as_raw() as usize == key)
            .map(|e| (e.fence.clone(), e.value))
    };
    if let Some((fence, value)) = wait {
        ASYNC_COUNTS[2].fetch_add(1, Ordering::Relaxed);
        let _zone = larp_tracy::zone!("residency: a view waits for its texture");
        wait_for(&fence, value);
    }
}

fn wait_for(fence: &ID3D12Fence, value: u64) {
    // SAFETY: a null event waits synchronously. On failure, poll until
    // completion or device removal (GetCompletedValue returns u64::MAX).
    unsafe {
        if fence
            .SetEventOnCompletion(value, windows::Win32::Foundation::HANDLE::default())
            .is_err()
        {
            while fence.GetCompletedValue() < value {
                std::thread::yield_now();
            }
        }
    }
}

/// For the line of `crate::made`: textures made resident asynchronously,
/// enqueues refused, views that waited, queue waits.
pub(crate) fn async_counts() -> [u64; 4] {
    ASYNC_COUNTS.each_ref().map(|c| c.load(Ordering::Relaxed))
}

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
