//! Buffers whose card memory follows their use: ray tracing's structure memory and positions'
//! pool (`crate::rt`) and the buffers of streamed geometry's pieces (`crate::pieces`), named by
//! addresses that must not change but used in a part of their size.
//!
//! A [`Sparse`] is a D3D12 reserved buffer (`CreateReservedResource`): its address range is its
//! whole size, and card memory is mapped into it chunk by chunk, a chunk a whole number of
//! 64 KiB tiles (`ID3D12CommandQueue::UpdateTileMappings`, whose ranges count "in tiles (not
//! bytes)"; a reserved resource may "have tiles from multiple heaps"). The memory of a chunk is
//! a piece of a heap of `crate::heaps` (kind `Card`, [`crate::heaps::Tiles`]), counted in the
//! memory account (`crate::hostmem`, the pool of the buffer's [`Class`]) while the chunk holds
//! it and back in the heaps when it does not. A buffer's layout is row-major, reserved or not, so its bytes
//! are where a whole buffer's are.
//!
//! Reserved resources need tiled resources tier 1 (`D3D12_FEATURE_D3D12_OPTIONS`); below it
//! they "cannot be used, not even for buffers". There, or where the creation fails,
//! [`Sparse::new`] makes nothing and the caller makes the buffer whole.
//!
//! "Mappings start off all NULL when a resource is initially created", and on tier 1 "GPU
//! reads or writes to NULL mappings are undefined": nothing may touch a chunk that is not
//! mapped. So what uses bytes of a buffer holds a [`Span`] of them ([`Sparse::span`]): each
//! chunk it touches counts one more user, and a chunk with no memory takes its piece then, at
//! the call, so that a want of heap memory is known where the work can still be refused. The
//! span's drop counts the users down. A chunk is unmapped (no memory), taken (its piece, the
//! mapping not yet on a queue) or mapped. A taken chunk whose users go to none gives its piece
//! back at once: nothing on a queue maps it. A mapped chunk with no user for [`IDLE_US`] is
//! unmapped: a structure freed and another built in its place a frame later costs no queue
//! operation.
//!
//! Acceleration structures (the ray-tracing specification, "Acceleration structure memory
//! restrictions"): "if a tile is ever mapped into an ASB and a non-ASB simultaneously ... this
//! is an error", so a piece is in one buffer at a time: it goes back to the heaps only after
//! its mapping to NULL has run ([`send`]), and a buffer that ends maps its chunks to NULL
//! before its pieces go. "Mapping a tile into or out of an acceleration structure invalidates
//! that tile's contents": a chunk is mapped before the first build into it, and unmapped only
//! with no user, so with no structure that lies in it.
//!
//! The queue operations ([`send`], from `Host::submit` beside the layer's other sends, ahead of
//! the submission's lists and under the submission lock): every taken chunk is mapped, on the
//! graphics queue, the send marked so that every compute submission from here on goes behind
//! it; every chunk to be unmapped is mapped to NULL there, behind every compute flight in the
//! air, and its piece goes back once the submission has finished (`crate::host::retire`). All
//! of a buffer's mappings go to the one queue, so they run in the order they were decided. A
//! span taken while a list is recorded has its chunks mapped at the start of the next
//! submission, whichever it is, ahead of that submission's lists; the list is submitted then or
//! later, behind the mapping in the graphics queue's order or by the compute queue's wait for
//! the sends.
//!
//! The pieces' buffers ([`Class::Geometry`]) are written from the copy queue (a piece's bytes
//! going up, `Host::pieces_send`), which nothing above orders against the graphics queue. So
//! every send that maps a chunk of theirs is followed by a signal of a fence of its own on the
//! graphics queue (`Host::geometry_tiles_sent`), and the copy queue waits for it before the
//! copies of that submission or any later one (`Host::copies_behind_tiles`): a copy into a
//! piece runs with the piece's chunks mapped. With resource-wide ordering, also signal for
//! idle unmaps: a later copy can write another chunk of the same live buffer. Dead buffers
//! cannot receive new copies. Before unmapping, graphics always waits on copies already
//! submitted (`Host::tiles_send`). Geometry still needs tier 2 for reads rounded past a
//! piece's end into an unmapped chunk to give zeros.
//!
//! Lock order: [`SPARSE`] is taken under any of `crate::rt`'s locks (a span dropped with a
//! structure's record, a range of the positions' pool, what a top level holds or what a heap
//! slot shows, under the lock of what held it) and under `crate::pieces`' state (a piece's
//! span taken and dropped), never before one; under it only the heaps'
//! lock is taken (a chunk's piece taken or given back), and under that the list of what was
//! made (`crate::made`, a new heap). The submission lock is held around
//! [`send`] and never taken under [`SPARSE`]; nothing is retired under it.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use windows::Win32::Graphics::Direct3D12::*;
use windows::Win32::Graphics::Dxgi::Common::DXGI_SAMPLE_DESC;
use windows::core::Interface;

/// D3D12's tile.
const TILE: u64 = D3D12_TILED_RESOURCE_TILE_SIZE_IN_BYTES as u64;

/// How long a mapped chunk stands with no user before it is unmapped, in microseconds.
const IDLE_US: u64 = 2_000_000;

#[path = "vram_idle.rs"]
mod vram_idle;
#[path = "sparse_identity63.rs"]
pub(crate) mod identity63;
#[path = "mapped_hold.rs"]
pub(crate) mod mapped_hold;
static NEXT_RT_US: AtomicU64 = AtomicU64::new(u64::MAX);

fn idle_pressure() -> u32 {
    #[cfg(all(test, windows))]
    if let Some(level) = idle_test::PRESSURE.get() { return level; }
    crate::cardmem::pressure_level()
}

fn publish_idle(normal: &VecDeque<vram_idle::Token>, rt: &VecDeque<vram_idle::Token>) {
    let (full, short) = vram_idle::deadlines(normal, rt);
    NEXT_RT_US.store(if vram_idle::mode().pace { u64::MAX } else { short }, Ordering::Release);
    NEXT_IDLE_US.store(full, Ordering::Release);
}

/// What a buffer is for, for the counts.
#[derive(Clone, Copy, PartialEq, Eq)]
#[repr(usize)]
pub(crate) enum Class {
    /// The positions' pool.
    Positions = 0,
    /// The title's structure memory.
    Structures = 1,
    /// The buffers of streamed geometry's pieces.
    Geometry = 2,
}

/// How many [`Class`]es there are.
const CLASSES: usize = 3;

impl Class {
    /// The pool of the memory account its chunks' memory is counted in.
    fn pool(self) -> crate::hostmem::Pool {
        match self {
            Class::Positions | Class::Structures => crate::hostmem::Pool::RayTracing,
            Class::Geometry => crate::hostmem::Pool::Geometry,
        }
    }

    /// The least tiled resources tier a buffer of it is reserved at: where nothing touches a
    /// chunk that is not mapped, the first; where a read or a late write may (module comment,
    /// the pieces' buffers), the second.
    fn tier(self) -> i32 {
        match self {
            Class::Positions | Class::Structures => D3D12_TILED_RESOURCES_TIER_1.0,
            Class::Geometry => D3D12_TILED_RESOURCES_TIER_2.0,
        }
    }
}

/// A reserved buffer, mapped where it is used. Its memory is let go when the last holder drops
/// it: the owner and every [`Span`] of it.
pub(crate) struct Sparse {
    id: u64,
    resource: ID3D12Resource,
    width: u64,
    /// A chunk's bytes: whole tiles.
    chunk: u64,
    class: Class,
}

// SAFETY: D3D12 objects are free-threaded.
unsafe impl Send for Sparse {}
// SAFETY: as above.
unsafe impl Sync for Sparse {}

/// Chunks `first` to `last` of a [`Sparse`] in use: mapped from the next submission on, and not
/// unmapped while the span is held.
pub(crate) struct Span {
    sparse: Arc<Sparse>,
    first: u32,
    last: u32,
}

/// A chunk with memory: its users, its piece, whether its mapping was sent, and since when it
/// has had no user (the time its last user went, in [`crate::host::now_us`]'s microseconds).
struct Chunk {
    users: u32,
    tiles: crate::heaps::Tiles,
    mapped: bool,
    idle_at: Option<u64>,
}

/// A buffer alive, by its id: its chunks with memory, by index. `dead`: its owner and spans are
/// gone; its mapped chunks are mapped to NULL at the next [`send`], then it goes.
struct Entry {
    resource: ID3D12Resource,
    chunk: u64,
    width: u64,
    class: Class,
    chunks: BTreeMap<u32, Chunk>,
    dead: bool,
}

/// The buffers alive and the work for the next [`send`]: chunks taken (to be mapped), chunks
/// whose last user went (by that time, oldest first; one used again since is passed over), and
/// buffers ended with chunks mapped.
struct Registry {
    buffers: BTreeMap<u64, Entry>,
    next: u64,
    to_map: BTreeSet<(u64, u32)>,
    idle: VecDeque<(u64, u64, u32)>,
    // Opt-in RT tokens only. Ordinary schedules retain the original FIFO.
    rt_idle: VecDeque<vram_idle::Token>,
    grace: mapped_hold::Grace,
    pace: vram_idle::Pace,
    idle_stats: [vram_idle::Stats; CLASSES],
    dead: Vec<u64>,
}

// SAFETY: D3D12 objects are free-threaded.
unsafe impl Send for Registry {}

static SPARSE: Mutex<Registry> =
    Mutex::new(Registry { buffers: BTreeMap::new(), next: 0, to_map: BTreeSet::new(), idle: VecDeque::new(), rt_idle: VecDeque::new(), grace: mapped_hold::Grace::empty(), pace: vram_idle::Pace::EMPTY, idle_stats: [vram_idle::EMPTY; CLASSES], dead: Vec::new() });

fn registry() -> std::sync::MutexGuard<'static, Registry> {
    SPARSE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether the next send must run (pending mapping review or `to_map` or `dead` non-empty):
/// set under [`SPARSE`]'s lock, read without it.
static URGENT: AtomicBool = AtomicBool::new(false);

/// Earliest `crate::host::now_us()` timestamp at which the oldest entry in
/// `idle` becomes eligible to unmap (`u64::MAX`: `idle` is empty). Avoids
/// locking [`SPARSE`] on every submission during the 2 s idle grace period.
static NEXT_IDLE_US: AtomicU64 = AtomicU64::new(u64::MAX);

/// The device's tiled resources tier, asked once (-1: not yet).
static TIER: AtomicI32 = AtomicI32::new(-1);

/// Per [`Class`]: reserved buffers alive, their bytes, bytes of chunks with memory, chunks
/// mapped; buffers made whole in place of reserved ones and spans refused for want of heap
/// memory, since the start; chunks mapped and unmapped since the last report.
static BUFFERS: [AtomicU64; CLASSES] = [const { AtomicU64::new(0) }; CLASSES];
static RESERVED: [AtomicU64; CLASSES] = [const { AtomicU64::new(0) }; CLASSES];
static HELD: [AtomicU64; CLASSES] = [const { AtomicU64::new(0) }; CLASSES];
static MAPPED: [AtomicU64; CLASSES] = [const { AtomicU64::new(0) }; CLASSES];
static WHOLE: [AtomicU64; CLASSES] = [const { AtomicU64::new(0) }; CLASSES];
static REFUSED: [AtomicU64; CLASSES] = [const { AtomicU64::new(0) }; CLASSES];
static MAPS: [AtomicU64; CLASSES] = [const { AtomicU64::new(0) }; CLASSES];
static UNMAPS: [AtomicU64; CLASSES] = [const { AtomicU64::new(0) }; CLASSES];

/// The device's tiled resources tier (0 where it is not known).
fn tier(device: &ID3D12Device) -> i32 {
    let known = TIER.load(Ordering::Relaxed);
    if known >= 0 {
        return known;
    }
    let mut options = D3D12_FEATURE_DATA_D3D12_OPTIONS::default();
    // SAFETY: a plain query into a struct of its size.
    let asked = unsafe {
        device.CheckFeatureSupport(D3D12_FEATURE_D3D12_OPTIONS, (&raw mut options).cast(), size_of_val(&options) as u32)
    };
    let mut tier = if asked.is_ok() { options.TiledResourcesTier.0 } else { 0 };
    // NVIDIA's driver can exhaust GPU address mappings under vkd3d
    // (PR #204). Leave Radeon and native Windows on their existing path.
    let whole = std::env::var("LARP_WINE_NO_SPARSE").map_or_else(
        |_| crate::host::on_wine() && larp_shader::emit::host_nvidia(),
        |v| v.trim() != "0",
    );
    if whole && tier >= D3D12_TILED_RESOURCES_TIER_1.0 {
        tracing::info!(tier, "LARP_WINE_NO_SPARSE: using whole buffers");
        TIER.store(0, Ordering::Relaxed);
        return 0;
    }
    // `LARP_RT_WHOLE`: the buffers are made whole whatever the device has, for a frame
    // capture: a replay builds the structures again in buffers it maps itself, and one of a
    // capture with reserved buffers stopped the card in a structure build (NVIDIA Nsight
    // Graphics 2026.4 under Proton; whether the mappings are why is not shown).
    if tier >= D3D12_TILED_RESOURCES_TIER_1.0 && std::env::var_os("LARP_RT_WHOLE").is_some() {
        tracing::info!(
            tier,
            "LARP_RT_WHOLE: ray tracing's structure memory and positions' pool are made whole although the host \
             device has tiled resources"
        );
        tier = 0;
        TIER.store(tier, Ordering::Relaxed);
        return tier;
    }
    TIER.store(tier, Ordering::Relaxed);
    if tier < D3D12_TILED_RESOURCES_TIER_1.0 {
        tracing::warn!(
            tier,
            "no tiled resources on the host device: ray tracing's structure memory and positions' pool and the buffers of \
             streamed geometry are made whole"
        );
    } else {
        tracing::info!(
            tier,
            "tiled resources on the host device: ray tracing's structure memory and positions' pool are reserved buffers, \
             mapped where they are used; the buffers of streamed geometry too from tier 2"
        );
    }
    tier
}

/// A buffer of `class` was made whole where a reserved one was asked for (counted).
pub(crate) fn whole(class: Class) {
    WHOLE[class as usize].fetch_add(1, Ordering::Relaxed);
}

fn reserved_width(size: u64, chunk: u64) -> Option<u64> {
    if chunk == 0 || !chunk.is_multiple_of(TILE) {
        return None;
    }
    let width = size.max(1).checked_next_multiple_of(chunk)?;
    // Mapping coordinates are measured in tiles, even for multi-tile chunks.
    (width / TILE <= u64::from(u32::MAX)).then_some(width)
}

fn span_bounds(width: u64, chunk: u64, at: u64, len: u64) -> Option<(u32, u32)> {
    let end = at.checked_add(len.max(1))?;
    if chunk == 0 || end > width {
        return None;
    }
    Some((u32::try_from(at / chunk).ok()?, u32::try_from((end - 1) / chunk).ok()?))
}

#[test]
fn jjam_bounds_reserved_width() {
    assert_eq!(reserved_width(0, TILE), Some(TILE));
    assert_eq!(reserved_width(TILE + 1, TILE), Some(2 * TILE));
    assert_eq!(reserved_width(1, 0), None);
    assert_eq!(reserved_width(1, TILE + 1), None);
    assert_eq!(reserved_width(u64::MAX, TILE), None);
    let last = u64::from(u32::MAX) * TILE;
    assert_eq!(reserved_width(last, TILE), Some(last));
    assert_eq!(reserved_width(last, 2 * TILE), None);
}

#[test]
fn jjam_bounds_span_requires_every_byte() {
    let width = 2 * TILE;
    assert_eq!(span_bounds(width, TILE, 0, TILE), Some((0, 0)));
    assert_eq!(span_bounds(width, TILE, TILE - 1, 2), Some((0, 1)));
    assert_eq!(span_bounds(width, TILE, TILE, TILE), Some((1, 1)));
    assert_eq!(span_bounds(width, TILE, width - 1, 0), Some((1, 1)));
    assert_eq!(span_bounds(width, TILE, width, 0), None);
    assert_eq!(span_bounds(width, TILE, TILE, TILE + 1), None);
    assert_eq!(span_bounds(width, TILE, 1, u64::MAX), None);
    assert_eq!(span_bounds(width, 0, 0, 1), None);
}

impl Sparse {
    /// A reserved buffer of `size` bytes (on `chunk`, whole tiles) starting in `state`, with
    /// unordered access, nothing mapped. `None` below the tiled resources tier its class needs
    /// ([`Class::tier`]) or where it cannot be made (said once): the caller makes the buffer
    /// whole.
    pub(crate) fn new(size: u64, chunk: u64, state: D3D12_RESOURCE_STATES, class: Class) -> Option<Arc<Sparse>> {
        let host = crate::host::host()?;
        if tier(&host.device) < class.tier() {
            return None;
        }
        let width = reserved_width(size, chunk)?;
        let desc = D3D12_RESOURCE_DESC {
            Dimension: D3D12_RESOURCE_DIMENSION_BUFFER,
            Width: width,
            Height: 1,
            DepthOrArraySize: 1,
            MipLevels: 1,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Layout: D3D12_TEXTURE_LAYOUT_ROW_MAJOR,
            Flags: D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS,
            ..Default::default()
        };
        let mut made: Option<ID3D12Resource> = None;
        // SAFETY: plain creation of a buffer.
        let r = unsafe { host.device.CreateReservedResource(&desc, state, None, &mut made) };
        let Some(resource) = r.as_ref().ok().and(made) else {
            static SAID: std::sync::Once = std::sync::Once::new();
            SAID.call_once(|| {
                tracing::warn!(error = ?r.err(), size, "a reserved buffer could not be made: made whole instead (said once)");
            });
            return None;
        };
        vram_idle::init();
        mapped_hold::init();
        let id = {
            let mut r = registry();
            let id = r.next;
            r.next += 1;
            r.buffers.insert(
                id,
                Entry { resource: resource.clone(), chunk, width, class, chunks: BTreeMap::new(), dead: false },
            );
            id
        };
        if class == Class::Structures && identity63::enabled() {
            // SAFETY: a live reserved buffer. The registry guard is gone.
            let base = unsafe { resource.GetGPUVirtualAddress() };
            identity63::created(id, base, width, chunk);
        }
        BUFFERS[class as usize].fetch_add(1, Ordering::Relaxed);
        RESERVED[class as usize].fetch_add(width, Ordering::Relaxed);
        Some(Arc::new(Sparse { id, resource, width, chunk, class }))
    }

    /// The buffer (its width the size asked for, on its chunk).
    pub(crate) fn resource(&self) -> &ID3D12Resource {
        &self.resource
    }

    /// A span of the `len` bytes at `at` (from its start): every chunk they touch counts a user
    /// more, and one with no memory takes a piece of a heap now. `None` (counted, said once)
    /// where a piece cannot be had: nothing is taken. `None` too for bytes past its end (not
    /// reached: its users' ranges lie in it).
    pub(crate) fn span(self: &Arc<Self>, at: u64, len: u64) -> Option<Span> {
        let (first, last) = span_bounds(self.width, self.chunk, at, len)?;
        let host = crate::host::host()?;
        let mut r = registry();
        let Registry { buffers, to_map, idle_stats, .. } = &mut *r;
        let measure = self.class != Class::Geometry && vram_idle::mode().stats;
        let mut sample = None;
        let entry = buffers.get_mut(&self.id)?;
        for c in first..=last {
            if let Some(k) = entry.chunks.get_mut(&c) {
                if k.users == 0 {
                    k.tiles.note(crate::tile_log::Event::Reuse, self.id, c, self.class as usize);
                }
                k.users += 1;
                if let Some(when) = k.idle_at.take() && measure {
                    let now = *sample.get_or_insert_with(crate::host::now_us);
                    idle_stats[self.class as usize].reuse(self.chunk, now.saturating_sub(when));
                }
                continue;
            }
            match crate::heaps::tiles(&host.device, crate::heaps::Kind::Card, self.class.pool(), self.chunk) {
                Some(tiles) => {
                    tiles.note(crate::tile_log::Event::Take, self.id, c, self.class as usize);
                    entry.chunks.insert(c, Chunk { users: 1, tiles, mapped: false, idle_at: None });
                    to_map.insert((self.id, c));
                    HELD[self.class as usize].fetch_add(self.chunk, Ordering::Relaxed);
                }
                None => {
                    if c > first {
                        release(&mut r, self.id, first, c - 1);
                    }
                    REFUSED[self.class as usize].fetch_add(1, Ordering::Relaxed);
                    static SAID: std::sync::Once = std::sync::Once::new();
                    SAID.call_once(|| {
                        tracing::warn!(
                            bytes = self.chunk,
                            "no heap memory for a chunk of a reserved buffer: what would use it is refused (said once, \
                             counted)"
                        );
                    });
                    return None;
                }
            }
        }
        if !r.to_map.is_empty() {
            URGENT.store(true, Ordering::Release);
        }
        Some(Span { sparse: self.clone(), first, last })
    }
}

impl Drop for Sparse {
    /// Its chunks that are not mapped give their pieces back now; those mapped are mapped to
    /// NULL at the next [`send`], and the buffer goes then. (No span of it is left: each holds
    /// it.)
    fn drop(&mut self) {
        let ended = {
            let mut r = registry();
            let Some(entry) = r.buffers.get_mut(&self.id) else { return };
            let before = entry.chunks.len() as u64;
            entry.chunks.retain(|&c, k| {
                if !k.mapped {
                    k.tiles.note(crate::tile_log::Event::Abandoned, self.id, c, self.class as usize);
                }
                k.mapped
            });
            let freed = before - entry.chunks.len() as u64;
            HELD[self.class as usize].fetch_sub(freed * self.chunk, Ordering::Relaxed);
            if entry.chunks.is_empty() {
                RESERVED[self.class as usize].fetch_sub(self.width, Ordering::Relaxed);
                BUFFERS[self.class as usize].fetch_sub(1, Ordering::Relaxed);
                r.buffers.remove(&self.id).map(|e| e.resource)
            } else {
                entry.dead = true;
                r.dead.push(self.id);
                URGENT.store(true, Ordering::Release);
                None
            }
        };
        if self.class == Class::Structures && identity63::enabled() {
            identity63::owner_dropped(self.id);
        }
        // (a submission running now may have used it)
        if let Some(resource) = ended {
            crate::host::retire(resource);
        }
    }
}

impl Span {
    /// Its chunks: the buffer's id, the first and the last.
    pub(crate) fn chunks(&self) -> (u64, u32, u32) {
        (self.sparse.id, self.first, self.last)
    }
}

impl Drop for Span {
    fn drop(&mut self) {
        release(&mut registry(), self.sparse.id, self.first, self.last);
    }
}

/// Chunks `first` to `last` of buffer `id` count a user less (under [`SPARSE`]'s lock). One
/// left with none gives its piece back if it is not mapped (nothing on a queue maps it), else
/// stands idle from now.
fn release(r: &mut Registry, id: u64, first: u32, last: u32) {
    let Registry { buffers, to_map, idle, rt_idle, idle_stats, .. } = r;
    let Some(entry) = buffers.get_mut(&id) else { return };
    let mode = vram_idle::mode();
    let rt = matches!(entry.class, Class::Positions | Class::Structures);
    let split = mode.separate(rt, entry.chunk);
    let mut added = false;
    let now = crate::host::now_us();
    for c in first..=last {
        let Some(k) = entry.chunks.get_mut(&c) else { continue };
        k.users = k.users.saturating_sub(1);
        if k.users > 0 {
            continue;
        }
        if k.mapped {
            if rt && mode.stats && k.idle_at.is_none() {
                idle_stats[entry.class as usize].enter(entry.chunk);
            }
            k.tiles.note(crate::tile_log::Event::Idle, id, c, entry.class as usize);
            k.idle_at = Some(now);
            if split { rt_idle.push_back((now, id, c)); } else { idle.push_back((now, id, c)); }
            added = true;
        } else {
            k.tiles.note(crate::tile_log::Event::Cancel, id, c, entry.class as usize);
            entry.chunks.remove(&c);
            to_map.remove(&(id, c));
            HELD[entry.class as usize].fetch_sub(entry.chunk, Ordering::Relaxed);
        }
    }
    if added { publish_idle(idle, rt_idle); }
}

/// A mapping to send: tiles of `resource` from `tile`, `tiles` of them, to a heap's tiles from
/// the second of `heap`, or to NULL.
struct Op {
    resource: ID3D12Resource,
    tile: u32,
    tiles: u32,
    heap: Option<(ID3D12Heap, u32)>,
}

/// The buffers' queue operations, ahead of the lists of the submission being prepared
/// (`Host::submit`, under the submission lock): every taken chunk mapped; every chunk idle for
/// [`IDLE_US`], and every mapped chunk of a buffer that ended, mapped to NULL, its piece going
/// back once this submission has finished (and an ended buffer with it).
pub(crate) fn send(host: &crate::host::Host) {
    send_impl(host, true);
}

/// May run twice ahead of the main send. Preserve all mandatory work,
/// reserving the extra RT work budget for the single final call.
pub(crate) fn send_for_pieces(host: &crate::host::Host) {
    send_impl(host, false);
}

fn send_impl(host: &crate::host::Host, allow_early: bool) {
    let urgent = URGENT.load(Ordering::Acquire);
    let now = if urgent {
        crate::host::now_us()
    } else {
        let full = NEXT_IDLE_US.load(Ordering::Acquire);
        let short = NEXT_RT_US.load(Ordering::Acquire);
        let next = if allow_early && short < full { vram_idle::wake(full, short, idle_pressure()) } else { full };
        if next == u64::MAX {
            return;
        }
        let now = crate::host::now_us();
        #[cfg(all(test, windows))]
        let now = idle_test::NOW.take().unwrap_or(now);
        if now < next {
            return;
        }
        now
    };
    let (mut maps, mut unmaps) = (Vec::new(), Vec::new());
    // Whether a chunk of the pieces' buffers is among those mapped (module comment).
    let mut geometry = false;
    let mut idle_geometry = false;
    let mut back: Vec<crate::heaps::Tiles> = Vec::new();
    let mut ended: Vec<ID3D12Resource> = Vec::new();
    {
        let mut r = registry();
        let Registry { buffers, to_map, idle, rt_idle, idle_stats, dead, pace, grace, .. } = &mut *r;
        let measure = vram_idle::mode().stats;
        for (id, c) in std::mem::take(to_map) {
            let Some(e) = buffers.get_mut(&id) else { continue };
            let Some(k) = e.chunks.get_mut(&c) else { continue };
            if k.mapped {
                continue;
            }
            k.mapped = true;
            k.tiles.note(crate::tile_log::Event::MapPlan, id, c, e.class as usize);
            geometry |= e.class == Class::Geometry;
            let tiles = (e.chunk / TILE) as u32;
            maps.push(Op {
                resource: e.resource.clone(),
                tile: c * tiles,
                tiles,
                heap: Some((k.tiles.heap().clone(), (k.tiles.at() / TILE) as u32)),
            });
            MAPPED[e.class as usize].fetch_add(1, Ordering::Relaxed);
            MAPS[e.class as usize].fetch_add(1, Ordering::Relaxed);
            if measure && e.class != Class::Geometry {
                let row = &mut idle_stats[e.class as usize];
                row.mapped = row.mapped.saturating_add(e.chunk);
            }
        }
        let level = if !allow_early || rt_idle.is_empty() { 0 } else { idle_pressure() };
        let mut batch = vram_idle::Batch::default();
        let paced = vram_idle::mode().pace && !rt_idle.is_empty();
        let spread = paced && vram_idle::deadline(rt_idle, IDLE_US) <= now && {
            let a = idle_stats[Class::Positions as usize];
            let b = idle_stats[Class::Structures as usize];
            pace.begin(crate::queue::presented(), crate::cardmem::rt_idle_slack(), idle_pressure(),
                       a.idle.saturating_add(b.idle), a.errors.saturating_add(b.errors))
        };
        let mut review = mapped_hold::Pass::new(grace, now);
        loop {
            let ((at, id, c), early, deferred) = if let Some(t) = review.next() {
                (t, false, true)
            } else {
                let item = if paced { pace.next(idle, rt_idle, now, spread) }
                    else { batch.pop(idle, rt_idle, now, level) };
                let Some((t, early)) = item else { break };
                (t, early, false)
            };
            // Every delayed token returns through the original ownership checks.
            let entry = buffers.get_mut(&id).filter(|e| !e.dead && e.chunks.get(&c)
                .is_some_and(|k| k.mapped && k.users == 0 && k.idle_at == Some(at)));
            if deferred { review.rechecked(entry.is_some()); }
            let Some(e) = entry else { continue };
            if !deferred && !early && review.defer((at, id, c), e.class, e.chunk, || e.chunks.get(&c)?.tiles.fixed_generation()) { continue; }
            let Some(k) = e.chunks.remove(&c) else { continue };
            let reason = if early { crate::tile_log::Event::EarlyNull } else { crate::tile_log::Event::IdleNull };
            k.tiles.note(reason, id, c, e.class as usize);
            if paced && e.class != Class::Geometry && e.chunk <= 1 << 20 {
                pace.accepted(e.chunk);
            }
            if early { batch.accepted(e.chunk); }
            if measure && e.class != Class::Geometry {
                idle_stats[e.class as usize].schedule(e.chunk, early);
            }
            idle_geometry |= e.class == Class::Geometry;
            let tiles = (e.chunk / TILE) as u32;
            unmaps.push(Op { resource: e.resource.clone(), tile: c * tiles, tiles, heap: None });
            back.push(k.tiles);
            let class = e.class as usize;
            MAPPED[class].fetch_sub(1, Ordering::Relaxed);
            UNMAPS[class].fetch_add(1, Ordering::Relaxed);
            HELD[class].fetch_sub(e.chunk, Ordering::Relaxed);
        }
        for id in std::mem::take(dead) {
            let Some(e) = buffers.remove(&id) else { continue };
            let (tiles, class) = ((e.chunk / TILE) as u32, e.class as usize);
            for (c, k) in e.chunks {
                k.tiles.note(crate::tile_log::Event::DeadNull, id, c, class);
                if measure && e.class != Class::Geometry && k.idle_at.is_some() {
                    idle_stats[class].end(e.chunk);
                }
                unmaps.push(Op { resource: e.resource.clone(), tile: c * tiles, tiles, heap: None });
                back.push(k.tiles);
                MAPPED[class].fetch_sub(1, Ordering::Relaxed);
                UNMAPS[class].fetch_add(1, Ordering::Relaxed);
                HELD[class].fetch_sub(e.chunk, Ordering::Relaxed);
            }
            RESERVED[class].fetch_sub(e.width, Ordering::Relaxed);
            BUFFERS[class].fetch_sub(1, Ordering::Relaxed);
            ended.push(e.resource);
        }
        URGENT.store(!to_map.is_empty() || !dead.is_empty() || grace.pending(), Ordering::Release);
        publish_idle(idle, rt_idle);
    }
    if !unmaps.is_empty() {
        host.tiles_send(true, |queue| update(queue, &mut unmaps));
        crate::tile_log::note(crate::tile_log::Event::NullSent, [0; 4], 0, 0, 0);
    }
    if !maps.is_empty() {
        host.tiles_send(false, |queue| update(queue, &mut maps));
        crate::tile_log::note(crate::tile_log::Event::MapSent, [0; 4], 0, 0, 0);
    }
    if geometry || (idle_geometry && host.tiles_after_copies()) {
        host.geometry_tiles_sent();
    }
    // The buffers before their pieces: no buffer left maps a piece given back.
    if !back.is_empty() || !ended.is_empty() {
        crate::host::retire((ended, back));
    }
}

/// A coalesced tile run within one `(resource, heap)` `UpdateTileMappings` batch.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct TileRun {
    tile: u32,
    tiles: u32,
    heap_tile: Option<u32>,
}

/// Coalesces adjacent contiguous tile runs sorted by `tile` within one `(resource, heap)` group.
fn coalesce_runs(sorted: impl IntoIterator<Item = TileRun>) -> Vec<TileRun> {
    let mut out: Vec<TileRun> = Vec::new();
    for run in sorted {
        if let Some(prev) = out.last_mut()
            && prev.tile.checked_add(prev.tiles) == Some(run.tile)
            && let Some(merged_tiles) = prev.tiles.checked_add(run.tiles)
        {
            let heap_contiguous = match (prev.heap_tile, run.heap_tile) {
                (None, None) => true,
                (Some(a), Some(b)) => a.checked_add(prev.tiles) == Some(b),
                _ => false,
            };
            if heap_contiguous {
                prev.tiles = merged_tiles;
                continue;
            }
        }
        out.push(run);
    }
    out
}

// Diagnostic totals for actual queue calls after grouping, across all sparse classes.
static MAPPING_CALLS: [AtomicU64; 2] = [const { AtomicU64::new(0) }; 2];

pub(crate) fn mapping_calls() -> [u64; 2] {
    MAPPING_CALLS.each_ref().map(|counter| counter.load(Ordering::Relaxed))
}

/// `ops` on `queue`: one `UpdateTileMappings` a buffer and heap (to NULL: a buffer),
/// with contiguous tile runs coalesced into fewer regions/ranges.
fn update(queue: &ID3D12CommandQueue, ops: &mut [Op]) {
    let group_key = |o: &Op| (o.resource.as_raw() as usize, o.heap.as_ref().map_or(0, |h| h.0.as_raw() as usize));
    ops.sort_by_key(|o| (group_key(o), o.tile));
    let report = !ops.is_empty() && crate::heaps::report_enabled();
    let mut calls = [0u64; 2];
    for group in ops.chunk_by(|a, b| group_key(a) == group_key(b)) {
        let runs = coalesce_runs(group.iter().map(|o| TileRun {
            tile: o.tile,
            tiles: o.tiles,
            heap_tile: o.heap.as_ref().map(|h| h.1),
        }));
        let coords: Vec<D3D12_TILED_RESOURCE_COORDINATE> =
            runs.iter().map(|r| D3D12_TILED_RESOURCE_COORDINATE { X: r.tile, Y: 0, Z: 0, Subresource: 0 }).collect();
        let sizes: Vec<D3D12_TILE_REGION_SIZE> =
            runs.iter().map(|r| D3D12_TILE_REGION_SIZE { NumTiles: r.tiles, UseBox: false.into(), ..Default::default() }).collect();
        let flag = if group[0].heap.is_some() { D3D12_TILE_RANGE_FLAG_NONE } else { D3D12_TILE_RANGE_FLAG_NULL };
        let flags: Vec<D3D12_TILE_RANGE_FLAGS> = vec![flag; runs.len()];
        let offsets: Vec<u32> = runs.iter().map(|r| r.heap_tile.unwrap_or(0)).collect();
        let counts: Vec<u32> = runs.iter().map(|r| r.tiles).collect();
        let n = runs.len() as u32;
        // SAFETY: our queue, a live reserved buffer and heap; arrays of `n` each; the regions lie
        // in the buffer and the heap ranges in the heap (pieces of it).
        unsafe {
            queue.UpdateTileMappings(
                &group[0].resource,
                n,
                Some(coords.as_ptr()),
                Some(sizes.as_ptr()),
                group[0].heap.as_ref().map(|h| &h.0),
                n,
                Some(flags.as_ptr()),
                Some(offsets.as_ptr()),
                Some(counts.as_ptr()),
                D3D12_TILE_MAPPING_FLAG_NONE,
            );
        }
        if report {
            calls[group[0].heap.is_none() as usize] += 1;
        }
    }
    if report {
        for (counter, n) in MAPPING_CALLS.iter().zip(calls) {
            if n != 0 {
                counter.fetch_add(n, Ordering::Relaxed);
            }
        }
    }
}

/// Nonblocking snapshot. Keep counter reads independent of the diagnostics reset.
pub(crate) fn report_pressure_idle() {
    let mode = vram_idle::mode();
    if !mode.stats { return; }
    let Ok(reg) = SPARSE.try_lock() else {
        tracing::info!("Jjamppong RT idle busy");
        return;
    };
    let snapshots = [Class::Positions, Class::Structures].map(|class| {
        let i = class as usize;
        let read = |c: &[AtomicU64; CLASSES]| c[i].load(Ordering::Relaxed);
        (i, reg.idle_stats[i], read(&HELD), read(&MAPPED), read(&REFUSED), read(&WHOLE))
    });
    let pace = reg.pace;
    drop(reg);
    if mode.pace {
        tracing::info!(limited_frames = pace.limited_frames, limited_calls = pace.limited_calls,
            scheduled = pace.scheduled, peak = pace.peak, bypasses = pace.bypasses, "Jjamppong RT pace v1");
    }
    for (class, row, held, chunks, refused, whole) in snapshots {
        tracing::info!(
            class, trim = mode.early, held, chunks, refused, whole, idle = row.idle, peak = row.peak,
            entered = row.entered, hot = row.hot, warm = row.warm, late = row.late,
            expired = row.expired, early = row.early, dead = row.dead, mapped = row.mapped,
            errors = row.errors, "Jjamppong RT idle v1"
        );
    }
}

/// A class's counts for the ray-tracing report.
#[cfg(feature = "diagnostics")]
pub(crate) struct Counts {
    /// The device's tiled resources tier (0: none, or not asked yet).
    pub(crate) tier: i32,
    /// Reserved buffers alive, their bytes, bytes with memory (chunks taken or mapped), chunks
    /// mapped.
    pub(crate) buffers: u64,
    pub(crate) reserved: u64,
    pub(crate) held: u64,
    pub(crate) mapped: u64,
    /// Since the start: buffers made whole in place of reserved ones, spans refused for want
    /// of heap memory.
    pub(crate) whole: u64,
    pub(crate) refused: u64,
    /// Since the last report: chunks mapped, unmapped.
    pub(crate) maps: u64,
    pub(crate) unmaps: u64,
}

/// [`Counts`] of `class` (the report takes those since the last).
#[cfg(feature = "diagnostics")]
pub(crate) fn counts(class: Class) -> Counts {
    let i = class as usize;
    let get = |a: &[AtomicU64; CLASSES]| a[i].load(Ordering::Relaxed);
    Counts {
        tier: TIER.load(Ordering::Relaxed).max(0),
        buffers: get(&BUFFERS),
        reserved: get(&RESERVED),
        held: get(&HELD),
        mapped: get(&MAPPED),
        whole: get(&WHOLE),
        refused: get(&REFUSED),
        maps: MAPS[i].swap(0, Ordering::Relaxed),
        unmaps: UNMAPS[i].swap(0, Ordering::Relaxed),
    }
}

#[cfg(all(test, windows))]
pub(crate) mod idle_test {
    use super::*;
    use crate::host::Host;

    thread_local! {
        pub(super) static NOW: std::cell::Cell<Option<u64>> = const { std::cell::Cell::new(None) };
        pub(super) static PRESSURE: std::cell::Cell<Option<u32>> = const { std::cell::Cell::new(None) };
    }

// Insert inside sparse::idle_test, alongside NOW and PRESSURE.
// Only called with Host::submitted held and STARTED ahead of FINISHED.
pub(crate) fn rt_control(host: &Host) {
    PRESSURE.set(Some(4));
    let b = Sparse::new(TILE, TILE, D3D12_RESOURCE_STATE_COMMON, Class::Structures).unwrap();
    let s = b.span(0, TILE).unwrap();
    send_for_pieces(host);
    drop(s);
    let deadline = NEXT_IDLE_US.load(Ordering::Acquire);
    assert_ne!(deadline, u64::MAX);
    assert_eq!(NEXT_RT_US.load(Ordering::Acquire), u64::MAX);
    NOW.set(Some(deadline - 1));
    send(host);
    assert_eq!(registry().buffers[&b.id].chunks.len(), 1);
    NOW.set(Some(deadline));
    send_for_pieces(host);
    assert!(registry().buffers[&b.id].chunks.is_empty());
    let row = registry().idle_stats[Class::Structures as usize];
    let stats = std::env::var("JJAM_RT_IDLE_STATS").as_deref() == Ok("1");
    assert_eq!(row.expired, if stats { TILE } else { 0 });
    assert_eq!((row.idle, row.early, row.errors), (0, 0, 0));
    println!("RT baseline with simulated level 4, stats {stats}, {row:?}");
    drop(b);
    send(host);
    assert!(registry().buffers.is_empty());
    PRESSURE.set(None);
}

pub(crate) fn rt_pressure(host: &Host) {
    const EARLY: u64 = 500_000;
    const POSITION: u64 = 1 << 20;
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            NOW.set(None);
            PRESSURE.set(None);
        }
    }

    fn at(host: &Host, when: u64, level: u32) {
        assert!(!URGENT.load(Ordering::Acquire), "test the non-urgent send path");
        PRESSURE.set(Some(level));
        NOW.set(Some(when));
        send(host);
        NOW.set(None);
    }

    // Sparse::span routes RT chunks of these sizes to CardTilesFixed, just
    // like the explicit small heap used by two_tiles for the geometry control.
    fn fixture(class: Class, size: u64, n: u64) -> (Arc<Sparse>, Span) {
        let buffer = Sparse::new(size * n, size, D3D12_RESOURCE_STATE_COMMON, class)
            .expect("reserve an RT mapping test buffer");
        let span = buffer.span(0, size * n).expect("allocate the requested RT chunks");
        assert_eq!(span.chunks(), (buffer.id, 0, n as u32 - 1));
        (buffer, span)
    }

    fn check(buffer: &Sparse, n: usize, users: u32) {
        let r = registry();
        let e = &r.buffers[&buffer.id];
        assert!(!e.dead);
        assert_eq!(e.chunks.len(), n);
        for k in e.chunks.values() {
            assert!(k.mapped);
            assert_eq!(k.users, users);
            assert_eq!(k.idle_at.is_some(), users == 0);
        }
    }

    fn backing(buffer: &Sparse) -> (usize, u64) {
        let r = registry();
        let t = &r.buffers[&buffer.id].chunks[&0].tiles;
        (t.heap().as_raw() as usize, t.at())
    }

    fn stamp(buffer: &Sparse) -> u64 {
        registry().buffers[&buffer.id].chunks[&0].idle_at.expect("last span released")
    }

    // Dead buffers must disappear on send. Later visits to either idle
    // queue must not unmap them again or leave an expired wake-up pending.
    fn clean(host: &Host) {
        send(host);
        assert!(registry().buffers.is_empty());
        let late = crate::host::now_us() + IDLE_US + 1;
        at(host, late, 4);
        at(host, late, 0);
        let r = registry();
        assert!(r.to_map.is_empty() && r.dead.is_empty());
        assert!(r.rt_idle.is_empty() && r.idle.is_empty());
        for row in r.idle_stats {
            assert_eq!((row.errors, row.idle), (0, 0));
            assert_eq!(row.entered, row.hot + row.warm + row.late + row.expired + row.early + row.dead);
            assert_eq!(row.mapped, row.expired + row.early + row.dead);
        }
        assert_eq!(NEXT_RT_US.load(Ordering::Acquire), u64::MAX);
        assert_eq!(NEXT_IDLE_US.load(Ordering::Acquire), u64::MAX);
        for i in 0..CLASSES {
            for field in [&BUFFERS, &RESERVED, &HELD, &MAPPED] {
                assert_eq!(field[i].load(Ordering::Relaxed), 0, "live sparse accounting for class {i}");
            }
            assert_eq!(MAPS[i].load(Ordering::Relaxed), UNMAPS[i].load(Ordering::Relaxed));
        }
        PRESSURE.set(Some(4));
    }

    assert_eq!(std::env::var("JJAM_RT_PRESSURE_IDLE").as_deref(), Ok("1"));
    assert_eq!(IDLE_US, 2_000_000);
    assert_eq!(TILE, 64 << 10);
    assert!(NOW.get().is_none() && PRESSURE.get().is_none());
    let _reset = Reset;
    PRESSURE.set(Some(4));
    let (geometry, g0, g1) = two_tiles(host);
    let (positions, p) = fixture(Class::Positions, POSITION, 1);
    let (structures, s) = fixture(Class::Structures, TILE, 1);
    let second = positions.span(0, 4).unwrap();
    send(host);
    check(&positions, 1, 2);
    check(&structures, 1, 1);
    let original = backing(&positions);
    let old_structure = backing(&structures);
    let maps = MAPS[Class::Positions as usize].load(Ordering::Relaxed);

    // Put geometry at the head of the ordinary FIFO. A stale position entry
    // at the head of the RT FIFO must not mask the later structure deadline.
    drop(g0);
    let ordinary = stamp(&geometry) + IDLE_US;
    assert_eq!(NEXT_IDLE_US.load(Ordering::Acquire), ordinary);
    assert_eq!(NEXT_RT_US.load(Ordering::Acquire), u64::MAX);
    drop(p);
    check(&positions, 1, 1);
    assert_eq!(NEXT_RT_US.load(Ordering::Acquire), u64::MAX);
    drop(second);
    let early = stamp(&positions) + EARLY;
    assert_eq!(NEXT_RT_US.load(Ordering::Acquire), early);
    let reacquired = positions.span(0, POSITION).unwrap();
    check(&positions, 1, 1);
    assert_eq!(backing(&positions), original);
    drop(s);
    let due = stamp(&structures) + EARLY;
    assert!(early <= due && due < ordinary);
    at(host, early - 1, 4);
    check(&structures, 1, 0);
    at(host, due, 0);
    check(&structures, 1, 0);
    at(host, due, 4);
    check(&structures, 0, 0);
    check(&positions, 1, 1);
    assert_eq!(backing(&positions), original);
    assert_eq!(MAPS[Class::Positions as usize].load(Ordering::Relaxed), maps);
    assert_eq!(MAPPED[Class::Geometry as usize].load(Ordering::Relaxed), 2);
    at(host, ordinary - 1, 0);
    assert_eq!(MAPPED[Class::Geometry as usize].load(Ordering::Relaxed), 2);
    at(host, ordinary, 0);
    check(&geometry, 1, 1);
    assert!(registry().buffers[&geometry.id].chunks.contains_key(&1));

    // Same virtual slot after unmap. The old backing is still retired behind
    // this test's outstanding submission, so it cannot be handed back yet.
    let new_span = structures.span(0, TILE).unwrap();
    assert_ne!(backing(&structures), old_structure);
    assert!(registry().to_map.contains(&(structures.id, 0)));
    send(host);
    check(&structures, 1, 1);
    drop((new_span, structures, reacquired, positions, g1, geometry));
    assert_eq!(registry().dead.len(), 3);
    clean(host);

    // A re-release creates a new timestamp. Even though users == 0 again,
    // the first entry cannot unmap the new idle period a microsecond early.
    let (b, first) = fixture(Class::Positions, POSITION, 1);
    send(host);
    drop(first);
    let old = stamp(&b);
    let again = b.span(0, POSITION).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1));
    drop(again);
    let new = stamp(&b);
    assert!(new > old);
    at(host, old + EARLY, 4);
    check(&b, 1, 0);
    at(host, new + EARLY - 1, 4);
    check(&b, 1, 0);
    at(host, new + EARLY, 4);
    check(&b, 0, 0);
    drop(b);
    clean(host);

    // Recovery before the short deadline leaves the full normal grace.
    let (b, first) = fixture(Class::Structures, TILE, 1);
    send(host);
    drop(first);
    let old = stamp(&b);
    at(host, old + EARLY, 0);
    at(host, old + IDLE_US - 1, 0);
    check(&b, 1, 0);
    at(host, old + IDLE_US, 0);
    check(&b, 0, 0);
    drop(b);
    clean(host);

    // One Span releases all its chunks with the same timestamp. Distinguish
    // the 16 MiB limit from the 32-chunk limit, including deferred work.
    for (class, size, cap) in [(Class::Positions, POSITION, 16u64), (Class::Structures, TILE, 32)] {
        let (b, all) = fixture(class, size, cap + 1);
        send_for_pieces(host);
        check(&b, (cap + 1) as usize, 1);
        drop(all);
        let due = stamp(&b) + EARLY;
        // Even with two piece upload passes this submission gets one extra budget.
        PRESSURE.set(Some(4));
        for _ in 0..2 {
            NOW.set(Some(due));
            send_for_pieces(host);
            assert!(NOW.take().is_none());
            check(&b, (cap + 1) as usize, 0);
        }
        at(host, due, 4);
        check(&b, 1, 0);
        assert_eq!(HELD[class as usize].load(Ordering::Relaxed), size);
        assert!(NEXT_RT_US.load(Ordering::Acquire) <= due);
        at(host, due + 1, 4);
        check(&b, 0, 0);
        drop(b);
        clean(host);
    }
    let r = registry();
    let [positions, structures, geometry] = r.idle_stats;
    assert_eq!(geometry.entered, 0);
    assert_eq!(positions.early, 18 * POSITION);
    assert_eq!(structures.early, 34 * TILE);
    assert_eq!(structures.expired, TILE);
    println!("Simulated pressure and time on real D3D12 queues. Positions {positions:?}, structures {structures:?}");
}

    pub(crate) fn two_tiles(host: &Host) -> (Arc<Sparse>, Span, Span) {
        assert!(registry().buffers.is_empty(), "run the hardware test in isolation");
        let buffer = Sparse::new(2 * TILE, TILE, D3D12_RESOURCE_STATE_COMMON, Class::Geometry)
            .expect("reserved geometry needs tiled resources tier 2");
        // Seed the two pending chunks from a 4 MiB heap instead of opening
        // the normal 64/128 MiB geometry pool for this tiny fixture.
        {
            let mut r = registry();
            for c in 0..2 {
                let tiles = crate::heaps::tiles(
                    &host.device,
                    crate::heaps::Kind::CardTilesFixed,
                    Class::Geometry.pool(),
                    TILE,
                )
                .expect("back one geometry tile");
                r.buffers.get_mut(&buffer.id).unwrap().chunks.insert(
                    c,
                    Chunk { users: 0, tiles, mapped: false, idle_at: None },
                );
                r.to_map.insert((buffer.id, c));
                HELD[Class::Geometry as usize].fetch_add(TILE, Ordering::Relaxed);
            }
        }
        let first = buffer.span(0, TILE).unwrap();
        let second = buffer.span(TILE, TILE).unwrap();
        send(host);
        (buffer, first, second)
    }

    pub(crate) fn unmap_first(host: &Host, buffer: &Sparse, first: Span) {
        drop(first);
        let deadline = NEXT_IDLE_US.load(Ordering::Acquire);
        {
            let r = registry();
            assert!(!URGENT.load(Ordering::Acquire));
            assert!(r.to_map.is_empty() && r.dead.is_empty());
            assert_eq!(r.idle.len(), 1);
            let (at, id, chunk) = r.idle[0];
            assert_eq!((id, chunk), (buffer.id, 0));
            assert_eq!(deadline, at + IDLE_US);
        }
        // Inject only the next non-urgent send's clock sample on this thread.
        NOW.set(Some(deadline));
        send(host);
        assert_eq!(NOW.take(), None, "missed the idle-only path");
        let r = registry();
        let entry = &r.buffers[&buffer.id];
        assert!(!entry.dead && r.idle.is_empty());
        assert_eq!(entry.chunks.len(), 1);
        assert!(entry.chunks[&1].mapped && entry.chunks[&1].users == 1);
    }
}

#[cfg(test)]
mod tests {
    use super::{TileRun, coalesce_runs};

    #[test]
    fn coalesce_contiguous_mapped_and_null_runs() {
        let null_runs = coalesce_runs([
            TileRun { tile: 0, tiles: 16, heap_tile: None },
            TileRun { tile: 16, tiles: 16, heap_tile: None },
            TileRun { tile: 48, tiles: 16, heap_tile: None },
            TileRun { tile: 64, tiles: 16, heap_tile: None },
        ]);
        assert_eq!(
            null_runs,
            vec![
                TileRun { tile: 0, tiles: 32, heap_tile: None },
                TileRun { tile: 48, tiles: 32, heap_tile: None },
            ]
        );

        let mapped_runs = coalesce_runs([
            TileRun { tile: 0, tiles: 16, heap_tile: Some(100) },
            TileRun { tile: 16, tiles: 16, heap_tile: Some(116) },
            // Resource contiguous, heap NOT contiguous -> must NOT merge
            TileRun { tile: 32, tiles: 16, heap_tile: Some(200) },
            TileRun { tile: 48, tiles: 16, heap_tile: Some(216) },
        ]);
        assert_eq!(
            mapped_runs,
            vec![
                TileRun { tile: 0, tiles: 32, heap_tile: Some(100) },
                TileRun { tile: 32, tiles: 32, heap_tile: Some(200) },
            ]
        );
    }
}
