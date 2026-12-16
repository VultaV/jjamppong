use std::collections::VecDeque;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering::Relaxed};
use std::sync::{Condvar, Mutex, MutexGuard, OnceLock, TryLockError};

use windows::Win32::Graphics::Direct3D12::{D3D12_RESOURCE_DIMENSION_BUFFER, ID3D12Resource};

fn enabled(var: &str) -> bool {
    // The other render options remain opt-in. They are independent of slot locking.
    std::env::var(var).is_ok_and(|v| matches!(v.trim(), "1" | "on" | "true"))
}

pub(crate) fn release_held() -> bool {
    static ENABLED: OnceLock<bool> = OnceLock::new();
    *ENABLED.get_or_init(|| enabled("LARP_OPT_RELEASE_HELD"))
}

// Streaming bursts can touch several thousand descriptors in one drain.
// Padded host locks use up to 256 KiB by default or 1 MiB for opt-in large heaps.
const STRIPES: usize = 4096;

#[repr(align(64))]
struct Stripe(Mutex<()>);

// Jjamppong host heap policy. Reference: larp-more-better 42e1644,
// descriptor/host/stripes.rs, via Darner 710852a and ReVIctory 74ff043.
// The key array remains indexed by the actual descriptor. No guest locks change.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum HostMap {
    Low,
    Mixed(u32),
    Rotated(u32),
}

impl HostMap {
    fn choose(count: usize, requested: Option<&str>) -> Self {
        // Preserve a one-to-one mapping whenever the existing stripes fit.
        if count <= STRIPES { return Self::Low; }
        let bits = count.min(16384).next_power_of_two().trailing_zeros();
        match requested {
            Some("mix4") => Self::Mixed(12),
            Some("mix16") => Self::Mixed(bits),
            Some("rotate16") => Self::Rotated(bits),
            _ => Self::Low,
        }
    }

    fn capacity(self, count: usize) -> usize {
        match self {
            Self::Low => count.min(STRIPES),
            Self::Mixed(bits) | Self::Rotated(bits) => 1usize << bits,
        }
    }

    #[inline]
    fn slot(self, index: u32) -> usize {
        match self {
            Self::Low => index as usize % STRIPES,
            Self::Mixed(bits) => (index.wrapping_mul(0x9e37_79b1) >> (32 - bits)) as usize,
            // Hash the page, then permute lanes within it. Every aligned page
            // retains a full set of distinct locks even for consecutive writes.
            Self::Rotated(bits) => {
                let mask = (1u32 << bits) - 1;
                let base = (index >> bits).wrapping_mul(0x9e37_79b1);
                ((index ^ base) & mask) as usize
            }
        }
    }
}

#[cfg(test)]
mod jjam_lmb_map {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn tiny_and_unknown_keep_the_exact_previous_mapping() {
        for n in [0, 1, 63, 64, 4095, 4096] {
            for value in [None, Some("mix4"), Some("mix16"), Some("rotate16")] {
                let m = HostMap::choose(n, value);
                assert_eq!(m.capacity(n), n);
                for i in 0..n { assert_eq!(m.slot(i as u32), i); }
            }
        }
        for value in [None, Some("16384"), Some(""), Some("MIX16")] {
            assert_eq!(HostMap::choose(1 << 20, value), HostMap::Low);
        }
    }

    #[test]
    fn storage_is_bounded_and_all_keys_are_addressable() {
        for count in [4097, 8192, 8193, 16384, 16385, 1 << 20] {
            for v in ["mix4", "mix16", "rotate16"] {
                let m = HostMap::choose(count, Some(v));
                let len = m.capacity(count);
                assert_eq!(len, if v == "mix4" { 4096 } else { count.min(16384).next_power_of_two() });
                for i in 0..count { assert!(m.slot(i as u32) < len); }
                assert!(m.slot(u32::MAX) < len);
            }
        }
    }

    #[test]
    fn blocking_and_nonblocking_paths_serialize_the_same_slot() {
        for v in ["mix4", "mix16", "rotate16"] {
            let map = HostMap::choose(65536, Some(v));
            let made = Made::with_map(65536, map);
            let other = (1..65536).find(|&i| map.slot(i) == map.slot(0)).unwrap();
            let mut first = made.lock(0);
            first.set(23);
            std::thread::scope(|scope| {
                scope.spawn(|| {
                    assert!(made.try_lock(0).is_none());
                    assert!(made.try_lock(other).is_none());
                    made.try_lock(4096).expect("separate stripes").set(47);
                });
            });
            drop(first);
            made.try_lock(other).unwrap().set(2026);
            assert_eq!(made.lock(0).get(), 23);
            assert_eq!(made.lock(other).get(), 2026);
            assert_eq!(made.lock(4096).get(), 47);
        }
    }

    #[test]
    fn rotated_keeps_aligned_pages_bijective_and_spreads_repeated_offsets() {
        for bits in [13, 14] {
            let m = HostMap::Rotated(bits);
            let n = 1u32 << bits;
            for page in 0..8 {
                let ids = (0..n).map(|i| m.slot(page*n+i)).collect::<HashSet<_>>();
                assert_eq!(ids.len(), n as usize);
            }
            let ids = (0..256).map(|i| m.slot(4096*i+37)).collect::<HashSet<_>>();
            assert_eq!(ids.len(), 256);
        }
    }

    #[test]
    fn address_stream_coverage() {
        for mode in ["base", "mix4", "mix16", "rotate16"] {
            let map = HostMap::choose(1 << 20, Some(mode));
            for (step,n) in [(1,4096),(16,4096),(64,4096),(256,4096),(4096,256),(16384,64)] {
                let ids = (0..n).map(|i| map.slot(step*i)).collect::<HashSet<_>>();
                println!("map={mode} step={step} n={n} unique={}",ids.len());
                if mode != "base" && step >= 4096 { assert!(ids.len() >= n as usize * 9 / 10); }
            }
        }
    }
}

pub(crate) struct Striped {
    map: HostMap,
    locks: Box<[Stripe]>,
    keys: Box<[AtomicU64]>,
}

/// The record keys of a host heap. All changes to a slot go through its
/// guard, which also protects the D3D12 descriptor and its registry state.
pub(crate) enum Made {
    Single(Mutex<Vec<u64>>),
    Striped(Box<Striped>),
}

pub(crate) enum MadeSlot<'a> {
    Single(MutexGuard<'a, Vec<u64>>, usize),
    Striped {
        _lock: MutexGuard<'a, ()>,
        key: &'a AtomicU64,
    },
}

impl Made {
    pub(crate) fn new(count: usize) -> Self {
        // Zooming rewrites thousands of texture views while the submission
        // thread drains earlier writes. Serialize by slot, so an unrelated
        // view cannot block the whole heap. Keep the old path for A/B tests.
        static STRIPED: OnceLock<bool> = OnceLock::new();
        let striped = *STRIPED.get_or_init(|| {
            !std::env::var("LARP_VIEW_STRIPES").is_ok_and(|v| matches!(v.trim(), "0" | "off" | "false"))
        });
        if striped && count > STRIPES {
            static POLICY: OnceLock<Option<String>> = OnceLock::new();
            let option = POLICY.get_or_init(|| std::env::var("JJAM_LMB_HOST_MAP").ok());
            let map = HostMap::choose(count, option.as_deref());
            if map != HostMap::Low {
                tracing::info!(count, locks = map.capacity(count), ?map, "Jjamppong LMB host stripes v1");
                return Self::with_map(count, map);
            }
        }
        Self::with_stripes(count, striped)
    }

    fn with_stripes(count: usize, striped: bool) -> Self {
        if striped {
            Self::with_map(count, HostMap::Low)
        } else {
            Self::Single(Mutex::new(vec![0; count]))
        }
    }

    fn with_map(count: usize, map: HostMap) -> Self {
        Self::Striped(Box::new(Striped {
            map,
            locks: (0..map.capacity(count)).map(|_| Stripe(Mutex::new(()))).collect(),
            keys: (0..count).map(|_| AtomicU64::new(0)).collect(),
        }))
    }

    pub(crate) fn lock(&self, index: u32) -> MadeSlot<'_> {
        let index = index as usize;
        match self {
            Self::Single(keys) => MadeSlot::Single(lock(keys), index),
            Self::Striped(table) => MadeSlot::Striped {
                _lock: lock(&table.locks[table.map.slot(index as u32)].0),
                key: &table.keys[index],
            },
        }
    }

    pub(crate) fn try_lock(&self, index: u32) -> Option<MadeSlot<'_>> {
        let index = index as usize;
        match self {
            Self::Single(keys) => Some(MadeSlot::Single(try_lock(keys)?, index)),
            Self::Striped(table) => Some(MadeSlot::Striped {
                _lock: try_lock(&table.locks[table.map.slot(index as u32)].0)?,
                key: &table.keys[index],
            }),
        }
    }
}

impl MadeSlot<'_> {
    pub(crate) fn get(&self) -> u64 {
        match self {
            Self::Single(keys, index) => keys[*index],
            Self::Striped { key, .. } => key.load(Relaxed),
        }
    }

    pub(crate) fn set(&mut self, value: u64) {
        match self {
            Self::Single(keys, index) => keys[*index] = value,
            Self::Striped { key, .. } => key.store(value, Relaxed),
        }
    }
}

#[cfg(test)]
mod made_tests {
    use super::{Made, STRIPES};

    #[test]
    fn unrelated_slots_can_progress_without_exposing_a_write_in_flight() {
        let made = Made::with_stripes(STRIPES + 1, true);
        let mut first = made.lock(0);
        first.set(0x1234_5678_9abc_def0);
        std::thread::scope(|scope| {
            scope.spawn(|| {
                assert!(made.try_lock(0).is_none());
                assert!(made.try_lock(STRIPES as u32).is_none());
                made.try_lock(1).expect("independent slot").set(123);
            });
        });
        drop(first);
        made.lock(STRIPES as u32).set(456);
        assert_eq!(made.lock(0).get(), 0x1234_5678_9abc_def0);
        assert_eq!(made.lock(1).get(), 123);
        assert_eq!(made.lock(STRIPES as u32).get(), 456);
    }

    #[test]
    fn single_lock_still_serializes_slots_and_preserves_keys() {
        let made = Made::with_stripes(2, false);
        let mut first = made.lock(0);
        first.set(42);
        std::thread::scope(|scope| {
            scope.spawn(|| assert!(made.try_lock(1).is_none()));
        });
        drop(first);
        assert_eq!(made.lock(0).get(), 42);
        assert_eq!(made.lock(1).get(), 0);
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

fn try_lock<T>(mutex: &Mutex<T>) -> Option<MutexGuard<'_, T>> {
    match mutex.try_lock() {
        Ok(guard) => Some(guard),
        Err(TryLockError::Poisoned(e)) => Some(e.into_inner()),
        Err(TryLockError::WouldBlock) => None,
    }
}

/// State shared by the slot locks. A buffer word can contain bits from
/// several stripes, so membership changes are atomic.
pub(crate) struct Mirror {
    strides: Box<[AtomicU32]>,
    buffers: Box<[AtomicU64]>,
}

impl Mirror {
    pub(crate) fn new(words: usize, slots: usize) -> Option<Box<Self>> {
        static ENABLED: OnceLock<bool> = OnceLock::new();
        ENABLED
            .get_or_init(|| enabled("LARP_OPT_VIEW_MIRROR"))
            .then(|| Box::new(Self::allocate(words, slots)))
    }

    pub(crate) fn allocate(words: usize, slots: usize) -> Self {
        Self {
            strides: (0..words).map(|_| AtomicU32::new(0)).collect(),
            buffers: (0..slots.div_ceil(64)).map(|_| AtomicU64::new(0)).collect(),
        }
    }

    /// Only the slot's holder writes its word, both here and in the WC mapping.
    pub(crate) fn stride_changes(&self, index: u32, value: u32) -> bool {
        let cached = &self.strides[index as usize];
        if cached.load(Relaxed) == value {
            return false;
        }
        cached.store(value, Relaxed);
        true
    }

    pub(crate) fn is_buffer(&self, index: u32) -> bool {
        self.buffers[index as usize / 64].load(Relaxed) & (1 << (index % 64)) != 0
    }

    pub(crate) fn set_buffer(&self, index: u32, on: bool) {
        let word = &self.buffers[index as usize / 64];
        let bit = 1 << (index % 64);
        if on {
            word.fetch_or(bit, Relaxed);
        } else {
            word.fetch_and(!bit, Relaxed);
        }
    }
}

const MOST_OBJECTS: usize = 16_384;
const MOST_BYTES: u64 = 64 << 20;
const SLICE: usize = 256;

struct Reaped {
    resource: ID3D12Resource,
    bytes: u64,
}
// SAFETY: D3D12 resources are free-threaded. The worker drops these references.
unsafe impl Send for Reaped {}

struct Backlog {
    pending: VecDeque<Reaped>,
    objects: usize,
    bytes: u64,
}

static BACKLOG: Mutex<Backlog> = Mutex::new(Backlog {
    pending: VecDeque::new(),
    objects: 0,
    bytes: 0,
});
static WAKE: Condvar = Condvar::new();

fn last_bytes(resource: &ID3D12Resource) -> u64 {
    if crate::host::references(resource) != 1 {
        return 0;
    }
    // SAFETY: a live resource.
    let desc = unsafe { resource.GetDesc() };
    if desc.Dimension == D3D12_RESOURCE_DIMENSION_BUFFER {
        return desc.Width;
    }
    let texels = desc.Width * u64::from(desc.Height) * u64::from(desc.DepthOrArraySize);
    texels * 4 * if desc.MipLevels > 1 { 4 } else { 3 } / 3
}

fn reaper() {
    use windows::Win32::System::Threading::{
        GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
    };
    // SAFETY: sets the priority of this worker only.
    unsafe {
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
    let mut slice = Vec::with_capacity(SLICE);
    loop {
        {
            let mut backlog = lock(&BACKLOG);
            while backlog.pending.is_empty() {
                backlog = WAKE.wait(backlog).unwrap_or_else(|e| e.into_inner());
            }
            let count = backlog.pending.len().min(SLICE);
            slice.extend(backlog.pending.drain(..count));
        }
        let count = slice.len();
        let bytes: u64 = slice.iter().map(|r: &Reaped| r.bytes).sum();
        for item in slice.drain(..) {
            drop(item.resource);
        }
        crate::host::invalidate_target_views();
        {
            let mut backlog = lock(&BACKLOG);
            backlog.objects -= count;
            backlog.bytes -= bytes;
        }
        std::thread::yield_now();
    }
}

/// Drop fence-complete resources on the worker whenever its backlog has
/// room. A full backlog or unavailable worker falls back to dropping here.
pub(crate) fn reap(resources: impl IntoIterator<Item = ID3D12Resource>) {
    let mut resources = resources.into_iter().peekable();
    if resources.peek().is_none() {
        return;
    }
    static STARTED: OnceLock<bool> = OnceLock::new();
    if !*STARTED.get_or_init(|| {
        std::thread::Builder::new()
            .name("larp-reaper".into())
            .spawn(reaper)
            .inspect_err(
                |e| tracing::warn!(error = %e, "could not start the D3D12 resource reaper"),
            )
            .is_ok()
    }) {
        return;
    }
    let items: Vec<_> = resources
        .map(|resource| Reaped {
            bytes: last_bytes(&resource),
            resource,
        })
        .collect();
    let mut overflow = Vec::new();
    let mut backlog = lock(&BACKLOG);
    for item in items {
        if backlog.objects == MOST_OBJECTS || item.bytes > MOST_BYTES - backlog.bytes {
            overflow.push(item);
            continue;
        }
        backlog.objects += 1;
        backlog.bytes += item.bytes;
        backlog.pending.push_back(item);
    }
    let wake = !backlog.pending.is_empty();
    drop(backlog);
    if wake {
        WAKE.notify_one();
    }
    drop(overflow);
}
