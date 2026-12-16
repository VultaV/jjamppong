//! Host copies of memory the GPU owns outside the title's alias pool
//! (`crate::shadow`'s owned copies), placed in heaps shared by many.
//!
//! Each such copy was a committed buffer of its own. Making one is a call
//! into the kernel, 1 to 3 ms on an RTX 5060, on the title's render thread
//! that binds the view asking for it. A frame reset made about 210 of them
//! in one frame (190 to 370 ms of the reset's stall), and the world's entry
//! 2,320 (640 ms). Placing a buffer in a heap made already takes
//! microseconds.
//!
//! A copy is placed at the next free offset of the heap made last, and a
//! range is never placed twice: a heap is zeroed when it is made, so a copy
//! starts with zeroed bytes, as a committed buffer did. The allocator lets
//! go of a heap once full or when the next copy cannot fit. Each placed copy
//! holds its heap (`crate::poolheap::hold`), so a heap goes with the last
//! copy in it, after the card is done with that copy. A copy larger than
//! [`LARGEST`] is committed as before, and so is one whose heap or placement
//! the host refuses.
//!
//! **What heaps keep.** A copy that lives on keeps its whole heap, with the
//! ranges of copies gone before it. So the bytes of the copies alive
//! (`Counts::live`) and of the heaps they keep (`Counts::kept`) are
//! counted, and a heap is made only while the heaps kept, with it, stay
//! within twice the copies alive and [`SLACK`] ([`may_grow`]). Past that a
//! copy is committed on its own until copies are let go. So the heaps
//! kept never pass twice the most bytes of copies alive at once, the slack
//! and the heap being filled; a committed buffer each kept the bytes alive.

use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, LazyLock, Mutex};

use windows::Win32::Graphics::Direct3D12::{
    D3D12_HEAP_DESC, D3D12_HEAP_FLAG_ALLOW_ONLY_BUFFERS, D3D12_HEAP_PROPERTIES,
    D3D12_HEAP_TYPE_DEFAULT, ID3D12Heap,
};

/// Default GPU heap size and the fixed size of a shared system-memory heap.
const HEAP: u64 = 16 << 20;
/// Even the smallest GPU heap holds at least four of the largest copies.
const LARGEST: u64 = 1 << 20;
/// A buffer's placement alignment.
const ALIGN: u64 = 1 << 16;
/// What the heaps kept may hold past twice the copies alive.
const SLACK: u64 = 64 << 20;

fn card_size(setting: Option<&str>) -> u64 {
    match setting.map(str::trim) {
        Some("4") => 4 << 20,
        Some("8") => 8 << 20,
        Some("16") => 16 << 20,
        _ => HEAP,
    }
}

/// Each pool has one immutable capacity for the entire run, including
/// after a heap leaves the allocator and its placements outlive it.
struct Counts {
    size: u64,
    live: AtomicU64,
    kept: AtomicU64,
    created: AtomicU64,
    failed: AtomicU64,
    denied: AtomicU64,
}

impl Counts {
    const fn new(size: u64) -> Self {
        Self {
            size,
            live: AtomicU64::new(0),
            kept: AtomicU64::new(0),
            created: AtomicU64::new(0),
            failed: AtomicU64::new(0),
            denied: AtomicU64::new(0),
        }
    }
}

static COUNTS: LazyLock<Counts> = LazyLock::new(|| {
    Counts::new(card_size(std::env::var("JJAM_COPY_SLAB_MB").ok().as_deref()))
});

/// GPU slab allocator only. The relaxed samples can straddle a placement.
/// Live counts aligned placement bytes. Kept counts books, including the
/// open heap. A resource may retain a heap past its book via poolheap::hold.
/// hostmem continues to account for actual heap destruction independently.
/// Created and failed count heap creation attempts by outcome. Denied
/// counts requests diverted to the fallback by the allocator's growth cap.
pub(crate) fn report_residency() {
    let c = &*COUNTS;
    tracing::info!(
        size = c.size,
        live = c.live.load(Relaxed),
        kept = c.kept.load(Relaxed),
        created = c.created.load(Relaxed),
        failed = c.failed.load(Relaxed),
        denied = c.denied.load(Relaxed),
        "Jjamppong copy slabs"
    );
}

/// A heap's share of `Counts::kept`, given back when the last copy in it
/// and the heap's turn as the one placed in are over.
struct Book {
    counts: &'static Counts,
}

impl Drop for Book {
    fn drop(&mut self) {
        self.counts.kept.fetch_sub(self.counts.size, Relaxed);
    }
}

/// A copy's place: kept with the copy, it counts the copy's bytes as alive
/// and its heap as kept until the copy is let go.
pub(crate) struct Placed {
    book: Arc<Book>,
    bytes: u64,
}

impl Drop for Placed {
    fn drop(&mut self) {
        self.book.counts.live.fetch_sub(self.bytes, Relaxed);
    }
}

/// Where in a heap whose next free offset is `next` a buffer of `size`
/// bytes goes (the offset, and the next free one after it); `None` if it
/// does not fit.
fn fit(next: u64, size: u64, capacity: u64) -> Option<(u64, u64)> {
    let at = next.checked_next_multiple_of(ALIGN)?;
    let end = at.checked_add(size.checked_next_multiple_of(ALIGN)?)?;
    (end <= capacity).then_some((at, end))
}

/// Whether one more heap may be made for a copy of `size` bytes, with
/// `live` bytes of copies alive and `kept` bytes of heaps kept.
fn may_grow(live: u64, kept: u64, size: u64, capacity: u64) -> bool {
    kept.saturating_add(capacity)
        <= live
            .saturating_add(size)
            .saturating_mul(2)
            .saturating_add(SLACK)
}

/// The heap placed in now, and its next free offset.
struct Now<H> {
    heap: H,
    next: u64,
    book: Arc<Book>,
}

/// The heaps copies are placed in, of `H` (a host heap; a stand-in in the
/// tests).
struct Slabs<H> {
    counts: &'static Counts,
    now: Option<Now<H>>,
}

/// Adapted from VODKA #1644 (larpcity/larp #6276, VictoryX-dev/Revive #110).
/// The old heap may call into the driver on final release, even if growth failed.
struct Placing<H> {
    placed: Option<(H, u64, Placed)>,
    gone: Option<H>,
}

impl<H: Clone> Slabs<H> {
    #[cfg(test)]
    fn place(&mut self, size: u64, make: impl FnOnce() -> Option<H>) -> Option<(H, u64, Placed)> {
        self.place_with_gone(size, make).placed
    }

    /// A heap and an offset in it, never placed before, for a buffer of
    /// `size` bytes, made by `make` if the last does not hold it; `None`
    /// for a copy to commit on its own.
    fn place_with_gone(&mut self, size: u64, make: impl FnOnce() -> Option<H>) -> Placing<H> {
        let mut out = Placing { placed: None, gone: None };
        if size == 0 || size > LARGEST {
            return out;
        }
        let bytes = size.next_multiple_of(ALIGN);
        let counts = self.counts;
        if let Some(n) = self.now.as_mut()
            && let Some((at, end)) = fit(n.next, bytes, counts.size)
        {
            n.next = end;
            counts.live.fetch_add(bytes, Relaxed);
            let placed = Placed {
                book: n.book.clone(),
                bytes,
            };
            out.placed = Some((n.heap.clone(), at, placed));
            // Nothing else can fit. The returned placement already holds
            // both the heap and its book. Release the allocator's heap
            // reference after unlocking, even if no more copies arrive.
            if end == counts.size {
                out.gone = self.now.take().map(|full| full.heap);
            }
            return out;
        }
        // Release the book before checking the budget. The last placed
        // copy, if any, still keeps its share of the accounting alive.
        out.gone = self.now.take().map(|n| n.heap);
        if !may_grow(counts.live.load(Relaxed), counts.kept.load(Relaxed), bytes, counts.size) {
            counts.denied.fetch_add(1, Relaxed);
            return out;
        }
        let Some((at, end)) = fit(0, bytes, counts.size) else { return out };
        let Some(heap) = make() else {
            counts.failed.fetch_add(1, Relaxed);
            return out;
        };
        counts.created.fetch_add(1, Relaxed);
        counts.kept.fetch_add(counts.size, Relaxed);
        let book = Arc::new(Book { counts });
        counts.live.fetch_add(bytes, Relaxed);
        let placed = Placed {
            book: book.clone(),
            bytes,
        };
        self.now = Some(Now {
            heap: heap.clone(),
            next: end,
            book,
        });
        out.placed = Some((heap, at, placed));
        out
    }
}

// The two heap types have different budgets and mapping requirements.
// Do not let system memory occupancy prevent a VRAM allocation or vice
// versa. A slab never reuses a range, so a partial copy still starts zeroed.
static SHARED_COUNTS: Counts = Counts::new(HEAP);
// Resolve the GPU size before locking so heap creation and bookkeeping
// always use the same value without reading the environment in the lock.
static SLABS: LazyLock<Mutex<Slabs<ID3D12Heap>>> =
    LazyLock::new(|| Mutex::new(Slabs { counts: &COUNTS, now: None }));
static SHARED: Mutex<Slabs<ID3D12Heap>> = Mutex::new(Slabs { counts: &SHARED_COUNTS, now: None });

// Only the once-per-second sweep touches this state. The allocation path
// already marks every new heap (created) and every placement (next).
#[derive(Default)]
struct Idle {
    created: u64,
    next: u64,
    last_ms: u64,
    sweeps: u8,
}

fn idle_trim_enabled(setting: Option<&str>) -> bool {
    setting == Some("1")
}

/// Drop the GPU allocator's last partial heap after three idle sweeps.
/// The separate system-memory allocator never participates. A true result
/// records a reference release. hostmem tracks actual heap destruction.
pub(crate) fn trim_idle() -> bool {
    static ON: LazyLock<bool> =
        LazyLock::new(|| idle_trim_enabled(std::env::var("JJAM_TRIM_COPY_IDLE").ok().as_deref()));
    static WATCH: Mutex<Idle> = Mutex::new(Idle { created: 0, next: 0, last_ms: 0, sweeps: 0 });
    if !*ON {
        return false;
    }
    let trimmed = trim_at(&SLABS, &WATCH, crate::host::now_ms(), |heap| {
        crate::host::references(heap) == 1
    });
    if trimmed {
        tracing::info!(size = COUNTS.size, "Jjamppong copy idle trim");
    }
    trimmed
}

fn trim_at<H>(
    slabs: &Mutex<Slabs<H>>,
    watch: &Mutex<Idle>,
    now_ms: u64,
    sole_heap: impl FnOnce(&H) -> bool,
) -> bool {
    let gone = {
        let Ok(mut idle) = watch.try_lock() else { return false };
        let Ok(mut pool) = slabs.try_lock() else {
            idle.sweeps = 0;
            return false;
        };
        let created = pool.counts.created.load(Relaxed);
        let Some(open) = pool.now.as_mut() else {
            idle.sweeps = 0;
            return false;
        };
        // The lock excludes new placements. A Placed can still be held
        // during buffer construction, and a resource kept by a GPU list
        // can outlive its Placed via poolheap::hold. Check both owners.
        if Arc::get_mut(&mut open.book).is_none() || !sole_heap(&open.heap) {
            idle.sweeps = 0;
            return false;
        }
        if idle.sweeps == 0 || idle.created != created || idle.next != open.next {
            *idle = Idle { created, next: open.next, last_ms: now_ms, sweeps: 1 };
            return false;
        }
        // Racing callers in one sweep cannot advance the counter twice.
        if now_ms.saturating_sub(idle.last_ms) < 1_000 {
            return false;
        }
        idle.last_ms = now_ms;
        idle.sweeps += 1;
        if idle.sweeps < 3 {
            return false;
        }
        idle.sweeps = 0;
        // Release the book under the lock before checking any new growth
        // budget. The final driver release must run outside both locks.
        pool.now.take().map(|open| open.heap)
    };
    let trimmed = gone.is_some();
    drop(gone);
    trimmed
}

/// Owned-copy slab placement defaults on (VGLALALA, vodka#1634).
fn enabled() -> bool {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    crate::perf_flags::env_bool(&ON, "LARP_COPY_SLAB", "owned-copy slab heaps")
}

/// A fresh range for an owned copy, or None to commit on its own.
pub(crate) fn place(size: u64) -> Option<(ID3D12Heap, u64, Placed)> {
    place_owned(&SLABS, size, enabled(), || make(false))
}

fn place_owned<H: Clone>(
    slabs: &Mutex<Slabs<H>>,
    size: u64,
    enabled: bool,
    make: impl FnOnce() -> Option<H>,
) -> Option<(H, u64, Placed)> {
    if !enabled {
        return None;
    }
    let out = slabs.lock().unwrap_or_else(|e| e.into_inner()).place_with_gone(size, make);
    drop(out.gone);
    out.placed
}

/// Adapted from larpcity/larp#5400. Retain the heap on the resource
/// itself before publishing it, including when it is a staging buffer
/// whose lifetime can extend past the shadow's.
pub(crate) fn shadow_buffer(size: u64, shared: bool) -> Option<(windows::Win32::Graphics::Direct3D12::ID3D12Resource, Placed)> {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    if size == 0 || size > LARGEST || !crate::perf_flags::env_bool(&ON, "LARP_SHADOW_SLABS", "pool small shadow buffers") {
        return None;
    }
    let (heap, offset, placed) = if shared {
        place_owned(&SHARED, size, true, || make(true))?
    } else {
        place(size)?
    };
    let buffer = crate::host::host()?.uav_buffer_from(&heap, offset, size)?;
    if !crate::poolheap::hold(&buffer, &heap) {
        return None;
    }
    crate::host::note_buffer(if shared { "shared" } else { "unordered access" }, &buffer, size);
    Some((buffer, placed))
}

fn properties(shared: bool) -> D3D12_HEAP_PROPERTIES {
    use windows::Win32::Graphics::Direct3D12::{
        D3D12_CPU_PAGE_PROPERTY_WRITE_BACK, D3D12_HEAP_TYPE_CUSTOM, D3D12_MEMORY_POOL_L0,
    };
    if shared {
        D3D12_HEAP_PROPERTIES {
            Type: D3D12_HEAP_TYPE_CUSTOM,
            CPUPageProperty: D3D12_CPU_PAGE_PROPERTY_WRITE_BACK,
            MemoryPoolPreference: D3D12_MEMORY_POOL_L0,
            ..Default::default()
        }
    } else {
        D3D12_HEAP_PROPERTIES { Type: D3D12_HEAP_TYPE_DEFAULT, ..Default::default() }
    }
}

fn make(shared: bool) -> Option<ID3D12Heap> {
    let host = crate::host::host()?;
    let counts = if shared { &SHARED_COUNTS } else { &*COUNTS };
    let desc = D3D12_HEAP_DESC {
        SizeInBytes: counts.size,
        Properties: properties(shared),
        Alignment: 0,
        Flags: D3D12_HEAP_FLAG_ALLOW_ONLY_BUFFERS,
    };
    let mut heap: Option<ID3D12Heap> = None;
    // SAFETY: plain creation.
    let made = unsafe { host.device.CreateHeap(&desc, &mut heap) };
    let Some(heap) = made.as_ref().ok().and(heap) else {
        static SAID: [std::sync::Once; 2] = [const { std::sync::Once::new() }; 2];
        SAID[usize::from(shared)].call_once(|| {
            tracing::warn!(error = ?made.err(), shared, "host copies: no heap to place them in: each is made on its own (said once)")
        });
        return None;
    };
    crate::hostmem::heap(crate::hostmem::Pool::Copies, &heap);
    crate::host::name(&heap, || if shared { "shared buffer copies".to_owned() } else { "GPU buffer copies".to_owned() });
    tracing::debug!(
        shared,
        live_mb = counts.live.load(Relaxed) >> 20,
        kept_mb = (counts.kept.load(Relaxed) + counts.size) >> 20,
        "host copies: a heap made for buffer copies"
    );
    Some(heap)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn counts() -> &'static Counts {
        Box::leak(Box::new(Counts::new(HEAP)))
    }

    #[test]
    fn idle_trim_requires_explicit_opt_in() {
        for value in [None, Some(""), Some("0"), Some("true"), Some(" 1"), Some("2")] {
            assert!(!idle_trim_enabled(value));
        }
        assert!(idle_trim_enabled(Some("1")));
    }

    #[test]
    fn idle_trim_waits_for_placements_then_for_resource_references() {
        let c = counts();
        let slabs = Mutex::new(Slabs { counts: c, now: None });
        let watch = Mutex::new(Idle::default());
        let (resource, _, placement) =
            place_owned(&slabs, 1, true, || Some(Arc::new(()))).unwrap();
        let heap = Arc::downgrade(&resource);
        for second in 0..3 {
            assert!(!trim_at(&slabs, &watch, second * 1000, |_| unreachable!()));
        }
        drop(placement);
        let sweep = |second: u64| trim_at(&slabs, &watch, second * 1000, |h| Arc::strong_count(h) == 1);
        for second in 3..6 {
            assert!(!sweep(second));
        }
        drop(resource);
        assert!(!sweep(6));
        assert!(!sweep(7));
        assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (0, HEAP));
        assert!(sweep(8));
        assert!(heap.upgrade().is_none());
        assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (0, 0));
        assert!(!sweep(9));
        let next = place_owned(&slabs, 1, true, || Some(Arc::new(()))).unwrap();
        assert_eq!((c.created.load(Relaxed), next.1), (2, 0));
    }

    #[test]
    fn idle_trim_restarts_after_brief_use_replacement_or_contention() {
        let c = counts();
        let slabs = Mutex::new(Slabs { counts: c, now: None });
        let watch = Mutex::new(Idle::default());
        let sweep = |ms| trim_at(&slabs, &watch, ms, |_| true);
        drop(place_owned(&slabs, ALIGN, true, || Some(1)).unwrap());
        assert!(!sweep(0));
        assert!(!sweep(1000));
        assert!(!sweep(1000));
        assert!(!sweep(1999));
        // A placement was both created and dropped between two observations.
        drop(place_owned(&slabs, ALIGN, true, || unreachable!()).unwrap());
        assert!(!sweep(2000));
        assert!(!sweep(3000));
        // A new heap with exactly the previous cursor is still a new sample.
        slabs.lock().unwrap().now.as_mut().unwrap().next = HEAP;
        drop(place_owned(&slabs, 2 * ALIGN, true, || Some(2)).unwrap());
        assert!(!sweep(4000));
        assert!(!sweep(5000));
        let guard = slabs.lock().unwrap();
        assert!(!sweep(6000));
        drop(guard);
        assert!(!sweep(7000));
        assert!(!sweep(8000));
        assert!(sweep(9000));
        assert_eq!((c.created.load(Relaxed), c.kept.load(Relaxed)), (2, 0));
    }

    #[test]
    fn idle_trim_releases_outside_both_locks_once_under_racing_sweeps() {
        struct Probe {
            slabs: std::sync::Weak<Mutex<Slabs<Arc<Probe>>>>,
            watch: Arc<Mutex<Idle>>,
            releases: Arc<AtomicU64>,
        }
        impl Drop for Probe {
            fn drop(&mut self) {
                // The other sweeper may hold these locks briefly. Check
                // lock release with the single caller below.
                if self.releases.fetch_add(1, Relaxed) == 0 {
                    assert!(self.slabs.upgrade().unwrap().try_lock().is_ok());
                    assert!(self.watch.try_lock().is_ok());
                }
            }
        }
        let slabs = Arc::new(Mutex::new(Slabs { counts: counts(), now: None }));
        let watch = Arc::new(Mutex::new(Idle::default()));
        let releases = Arc::new(AtomicU64::new(0));
        let make = || Some(Arc::new(Probe {
            slabs: Arc::downgrade(&slabs),
            watch: watch.clone(),
            releases: releases.clone(),
        }));
        for race in [false, true] {
            drop(place_owned(&slabs, 1, true, make).unwrap());
            let sweep = |ms| trim_at(&slabs, &watch, ms, |h| Arc::strong_count(h) == 1);
            assert!(!sweep(0));
            assert!(!sweep(1000));
            if race {
                std::thread::scope(|scope| {
                    let other = scope.spawn(|| sweep(2000));
                    assert_ne!(sweep(2000), other.join().unwrap());
                });
            } else {
                assert!(sweep(2000));
            }
        }
        assert_eq!(releases.load(Relaxed), 2);
    }

    #[test]
    fn gpu_size_accepts_only_four_eight_or_sixteen_mib_and_keeps_shared_fixed() {
        for (raw, mib) in [("4", 4_u64), (" 8 ", 8), ("16", 16)] {
            assert_eq!(card_size(Some(raw)), mib << 20);
        }
        for raw in [None, Some(""), Some("-4"), Some("0"), Some("2"), Some("8.0"),
                    Some("8MiB"), Some("04"), Some("32"), Some("18446744073709551616")] {
            assert_eq!(card_size(raw), 16 << 20);
        }
        assert_eq!(SHARED_COUNTS.size, 16 << 20);
    }

    #[test]
    fn identical_sparse_lifetimes_charge_only_heaps_with_a_live_placement() {
        for size in [4 << 20, 8 << 20, 16 << 20] {
            let c: &'static Counts = Box::leak(Box::new(Counts::new(size)));
            let mut slabs = Slabs { counts: c, now: None };
            let mut pins = Vec::new();
            // Identical request sequence and lifetimes in all three runs.
            // Keep the first copy of each 16 MiB group and release the rest.
            for index in 0_u64..64 {
                let (heap, at, place) = slabs.place(LARGEST, || Some(index)).unwrap();
                let absolute = index * LARGEST;
                assert_eq!(at, absolute % size);
                assert_eq!(heap * LARGEST, absolute - at);
                if index % 16 == 0 {
                    pins.push(place);
                }
            }
            assert!(slabs.now.is_none());
            assert_eq!(c.created.load(Relaxed), 64 * LARGEST / size);
            assert_eq!((c.failed.load(Relaxed), c.denied.load(Relaxed)), (0, 0));
            assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (4 * LARGEST, 4 * size));
            while let Some(pin) = pins.pop() {
                drop(pin);
                let left = pins.len() as u64;
                assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (left * LARGEST, left * size));
            }
        }
    }

    #[test]
    fn growth_denial_and_heap_failure_are_distinct_and_retryable_at_each_size() {
        for size in [4 << 20, 8 << 20, 16 << 20] {
            let c: &'static Counts = Box::leak(Box::new(Counts::new(size)));
            let mut slabs = Slabs { counts: c, now: None };
            let edge = SLACK + 2 * ALIGN - size;
            assert!(may_grow(0, edge, ALIGN, size));
            assert!(!may_grow(0, edge + ALIGN, ALIGN, size));
            c.kept.store(SLACK, Relaxed);
            assert!(slabs.place(ALIGN, || unreachable!()).is_none());
            assert_eq!((c.failed.load(Relaxed), c.denied.load(Relaxed)), (0, 1));
            c.kept.store(0, Relaxed);
            assert!(slabs.place(ALIGN, || None).is_none());
            assert_eq!((c.failed.load(Relaxed), c.denied.load(Relaxed)), (1, 1));
            assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (0, 0));
            let first = slabs.place(1, || Some(1)).unwrap();
            let second = slabs.place(1, || unreachable!()).unwrap();
            assert_eq!((first.1, second.1), (0, ALIGN));
            assert_eq!(c.created.load(Relaxed), 1);
            assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (2 * ALIGN, size));
            drop(slabs);
            drop(first);
            assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (ALIGN, size));
            drop(second);
            assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (0, 0));
        }
    }

    #[test]
    fn replaced_heap_releases_after_unlock_even_when_growth_fails() {
        use std::sync::Weak;

        struct Probe(Weak<Mutex<Slabs<Arc<Probe>>>>, Arc<AtomicU64>);
        impl Drop for Probe {
            fn drop(&mut self) {
                if let Some(slabs) = self.0.upgrade() {
                    assert!(slabs.try_lock().is_ok(), "heap released under the placement lock");
                    self.1.fetch_add(1, Relaxed);
                }
            }
        }

        for grow in [true, false] {
            let c = counts();
            let slabs = Arc::new(Mutex::new(Slabs { counts: c, now: None }));
            let released = Arc::new(AtomicU64::new(0));
            let make = || Arc::new(Probe(Arc::downgrade(&slabs), released.clone()));
            drop(place_owned(&slabs, ALIGN, true, || Some(make())).unwrap());
            slabs.lock().unwrap().now.as_mut().unwrap().next = HEAP;
            let next = place_owned(&slabs, ALIGN, true, || grow.then(make));
            assert_eq!(released.load(Relaxed), 1);
            assert_eq!(next.is_some(), grow);
            assert_eq!(slabs.lock().unwrap().now.is_some(), grow);
            assert_eq!(c.kept.load(Relaxed), if grow { HEAP } else { 0 });
            assert_eq!(c.live.load(Relaxed), if grow { ALIGN } else { 0 });
        }
    }

    #[test]
    fn filling_last_aligned_range_releases_allocator_reference_after_unlock() {
        // Check every handle release, including non-final COM-style releases.
        #[derive(Clone)]
        struct Heap {
            owner: std::sync::Weak<Mutex<Slabs<Heap>>>,
            token: Arc<()>,
        }
        impl Drop for Heap {
            fn drop(&mut self) {
                if let Some(owner) = self.owner.upgrade() {
                    assert!(owner.try_lock().is_ok(), "heap handle released under placement lock");
                }
            }
        }

        let c = counts();
        let slabs = Arc::new(Mutex::new(Slabs { counts: c, now: None }));
        let make = || Some(Heap { owner: Arc::downgrade(&slabs), token: Arc::new(()) });
        let (first, _, charge) = place_owned(&slabs, ALIGN, true, make).unwrap();
        let heap = Arc::downgrade(&first.token);
        drop((first, charge));
        for slot in 1..(HEAP / ALIGN - 1) {
            let (_, at, _) = place_owned(&slabs, ALIGN, true, || unreachable!()).unwrap();
            assert_eq!(at, slot * ALIGN);
        }
        // A partial heap stays available even after all placements expire.
        assert_eq!(heap.strong_count(), 1);
        assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (0, HEAP));
        let (last, at, charge) = place_owned(&slabs, 1, true, || unreachable!()).unwrap();
        assert_eq!(at, HEAP - ALIGN);
        assert!(slabs.lock().unwrap().now.is_none());
        assert_eq!(heap.strong_count(), 1);
        assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (ALIGN, HEAP));

        // Model poolheap::hold: the resource can outlive its shadow.
        let resource = last.clone();
        drop((last, charge));
        assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (0, 0));
        assert_eq!(heap.strong_count(), 1);
        drop(resource);
        assert!(heap.upgrade().is_none());
    }

    #[test]
    fn full_heap_survives_failed_growth_without_reusing_any_offset() {
        let c = counts();
        let slabs = Mutex::new(Slabs { counts: c, now: None });
        let first = place_owned(&slabs, LARGEST, true, || Some(Arc::new(()))).unwrap();
        assert_eq!(first.1, 0);
        for slot in 1..HEAP / LARGEST {
            let (heap, offset, _) = place_owned(&slabs, LARGEST, true, || unreachable!()).unwrap();
            assert!(Arc::ptr_eq(&first.0, &heap));
            assert_eq!(offset, slot * LARGEST);
        }
        assert!(slabs.lock().unwrap().now.is_none());
        assert!(place_owned(&slabs, ALIGN, true, || None).is_none());
        assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (LARGEST, HEAP));
        let next = place_owned(&slabs, ALIGN, true, || Some(Arc::new(()))).unwrap();
        assert_eq!(next.1, 0);
        assert!(!Arc::ptr_eq(&first.0, &next.0));
        assert_eq!(c.kept.load(Relaxed), 2 * HEAP);
        drop(first);
        assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (ALIGN, HEAP));
    }

    #[test]
    fn failed_growth_preserves_outstanding_placements_and_allows_retry() {
        let c = counts();
        let slabs = Mutex::new(Slabs { counts: c, now: None });
        let old = place_owned(&slabs, ALIGN, true, || Some(1)).unwrap();
        slabs.lock().unwrap().now.as_mut().unwrap().next = HEAP;
        assert!(place_owned(&slabs, ALIGN, true, || None).is_none());
        assert_eq!((c.kept.load(Relaxed), c.live.load(Relaxed)), (HEAP, ALIGN));
        let new = place_owned(&slabs, ALIGN, true, || Some(2)).unwrap();
        assert_eq!((new.0, new.1), (2, 0));
        assert_eq!(c.kept.load(Relaxed), 2 * HEAP);
        drop(old);
        assert_eq!((c.kept.load(Relaxed), c.live.load(Relaxed)), (HEAP, ALIGN));
    }

    #[test]
    fn disabled_copy_slabs_fall_back_without_allocating_or_consuming_a_range() {
        let c = counts();
        let slabs = Mutex::new(Slabs { counts: c, now: None });
        assert!(place_owned(&slabs, ALIGN, false, || unreachable!()).is_none());
        assert!(place_owned(&slabs, ALIGN, true, || None).is_none());
        let a = place_owned(&slabs, ALIGN, true, || Some(1u32)).unwrap();
        assert!(place_owned(&slabs, ALIGN, false, || unreachable!()).is_none());
        let b = place_owned(&slabs, ALIGN, true, || unreachable!()).unwrap();
        assert_eq!((a.0, a.1, b.0, b.1), (1, 0, 1, ALIGN));
        assert_eq!((c.live.load(Relaxed), c.kept.load(Relaxed)), (2 * ALIGN, HEAP));
    }

    #[test]
    fn shared_placements_match_the_committed_buffer_mapping_and_have_their_own_budget() {
        use windows::Win32::Graphics::Direct3D12::*;
        let shared = properties(true);
        assert_eq!(shared.Type, D3D12_HEAP_TYPE_CUSTOM);
        assert_eq!(shared.CPUPageProperty, D3D12_CPU_PAGE_PROPERTY_WRITE_BACK);
        assert_eq!(shared.MemoryPoolPreference, D3D12_MEMORY_POOL_L0);
        assert_eq!(properties(false).Type, D3D12_HEAP_TYPE_DEFAULT);
        assert!(!std::ptr::eq(&*COUNTS, &SHARED_COUNTS));
        assert!(shadow_buffer(0, true).is_none());
        assert!(shadow_buffer(LARGEST + 1, false).is_none());
    }

    #[test]
    fn copies_are_placed_one_after_another_on_64_kib() {
        assert_eq!(fit(0, 1, HEAP), Some((0, ALIGN)));
        assert_eq!(fit(ALIGN, 3 * ALIGN, HEAP), Some((ALIGN, 4 * ALIGN)));
        assert_eq!(fit(ALIGN + 1, ALIGN, HEAP), Some((2 * ALIGN, 3 * ALIGN)));
    }

    #[test]
    fn a_copy_that_does_not_fit_asks_for_a_new_heap() {
        for size in [4 << 20, 8 << 20, 16 << 20] {
            assert_eq!(fit(size - ALIGN, ALIGN, size), Some((size - ALIGN, size)));
            assert_eq!(fit(size - ALIGN, ALIGN + 1, size), None);
            assert_eq!(fit(size, 1, size), None);
            assert_eq!(fit(u64::MAX - 1, ALIGN, size), None);
        }
    }

    #[test]
    fn the_largest_copy_fits_a_fresh_heap_many_times() {
        for size in [4 << 20, 8 << 20, 16 << 20] {
            assert!(LARGEST <= size / 4);
            assert_eq!(fit(0, LARGEST, size), Some((0, LARGEST)));
        }
    }

    #[test]
    fn copies_and_heaps_are_counted_until_let_go() {
        let c = counts();
        let mut slabs = Slabs::<u32> {
            counts: c,
            now: None,
        };
        let a = slabs.place(1, || Some(1)).unwrap();
        let b = slabs.place(ALIGN + 1, || unreachable!()).unwrap();
        assert_eq!((a.0, a.1, b.0, b.1), (1, 0, 1, ALIGN));
        assert_eq!(
            (c.live.load(Relaxed), c.kept.load(Relaxed)),
            (3 * ALIGN, HEAP)
        );
        assert!(slabs.place(LARGEST + 1, || unreachable!()).is_none());
        drop((a, b));
        assert_eq!(c.live.load(Relaxed), 0);
        // The heap placed in now is still kept.
        assert_eq!(c.kept.load(Relaxed), HEAP);
        slabs.now = None;
        assert_eq!(c.kept.load(Relaxed), 0);
    }

    /// Places 200,000 copies of 64 KiB, the `n`th let go `life(n)` copies
    /// later (never for `None`), and checks after each that the heaps kept
    /// stay within twice the most copies alive so far, the slack and the
    /// heap being filled. Returns the copies placed, those left to commit,
    /// and the bytes of copies alive and of heaps kept at the end.
    fn churn(life: impl Fn(u32) -> Option<u32>) -> (u32, u32, u64, u64) {
        let c = counts();
        let mut slabs = Slabs::<u32> {
            counts: c,
            now: None,
        };
        let mut alive: std::collections::BTreeMap<u32, Vec<Placed>> = Default::default();
        let mut forever = Vec::new();
        let (mut placed, mut committed, mut most) = (0, 0, 0);
        for n in 0..200_000u32 {
            alive.remove(&n);
            match slabs.place(ALIGN, || Some(n)) {
                Some((_, _, p)) => {
                    placed += 1;
                    match life(n) {
                        Some(l) => alive.entry(n + l.max(1)).or_default().push(p),
                        None => forever.push(p),
                    }
                }
                None => committed += 1,
            }
            let (live, kept) = (c.live.load(Relaxed), c.kept.load(Relaxed));
            most = most.max(live);
            assert!(
                kept <= 2 * most + SLACK + HEAP,
                "kept {kept} most alive {most} at {n}"
            );
        }
        (
            placed,
            committed,
            c.live.load(Relaxed),
            c.kept.load(Relaxed),
        )
    }

    /// Copies let go after a few hundred others, as a frame's are: all are
    /// placed.
    #[test]
    fn short_lived_copies_are_all_placed() {
        let (placed, committed, _, kept) = churn(|n| Some(200 + n % 300));
        assert_eq!((placed, committed), (200_000, 0));
        // The copies of about two heaps alive at the end.
        assert!(kept <= 3 * HEAP, "kept {kept}");
    }

    /// Lifetimes from one copy to about 100,000, spread: the heaps kept stay
    /// within the bound, and every copy is placed or committed.
    #[test]
    fn staggered_lifetimes_stay_within_the_bound() {
        let (placed, committed, _, _) = churn(|n| Some(n.wrapping_mul(2_654_435_761) % 100_000));
        assert_eq!(placed + committed, 200_000);
    }

    /// One copy in seven kept for good pins every heap: past the bound the
    /// rest are committed on their own, and the heaps kept stay within it.
    #[test]
    fn copies_kept_for_good_fall_back_to_their_own_buffers() {
        let (placed, committed, _, _) = churn(|n| (n % 7 != 0).then_some(300));
        assert!(
            placed > 0 && committed > 0,
            "placed {placed} committed {committed}"
        );
    }
}
