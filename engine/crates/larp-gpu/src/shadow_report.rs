//! AMD 4. CPU-side observations only. A command recorded on a D3D12 list is
//! not proof of GPU completion or a visible shadow. An indirect call may cover
//! zero groups. Count bindings and commands separately, without GPU readbacks.
use crate::pipeline::host::HostPipeline;
use std::sync::{
    OnceLock,
    atomic::{AtomicU64, Ordering::Relaxed},
};

pub(crate) fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("JJAM_RT_REPORT").as_deref() == Ok("1"))
}

// Verified against the names and ray queries in shaders/replace/*.compute.hlsl.
// The RTShadowTrace32 variants form a separate group, independent of light type.
const PROGRAMS: [(&str, &str); 33] = [
    ("002e93a6cc2aa355", "local"),
    ("07c93bfb77fecebb", "local"),
    ("0873f80dd84a3c5c", "directional"),
    ("0e64f14fae060d04", "local"),
    ("1250dc0656b3c091", "temporal_hq"),
    ("17829ac71aab4e8d", "distant"),
    ("221925bf9ed4e06e", "temporal_hq"),
    ("22f3f0f74693bff9", "temporal_hq"),
    ("43ce3255529b200a", "temporal_hq"),
    ("4e816e1ef600ddcf", "local"),
    ("51ada146938b49a2", "directional"),
    ("534b3645dd344ab2", "temporal_hq"),
    ("559d9f0184e15fe3", "local"),
    ("693d1d787d4a22eb", "temporal_hq"),
    ("7ec122fc9eedf367", "temporal_hq"),
    ("813783478ebb80e6", "temporal_hq"),
    ("881646f629ed5b13", "temporal_hq"),
    ("96ccb14ef981fd85", "local"),
    ("9701445db7a7e2f9", "temporal_hq"),
    ("9ad3577822ed8af2", "temporal_hq"),
    ("a1b20bc47e3c9597", "distant"),
    ("a41f0b553a07e79d", "temporal_hq"),
    ("a96bb7e19625fc8d", "temporal_hq"),
    ("afeea48bbb9913ad", "distant"),
    ("b1e1f8b58b12a8bb", "temporal_hq"),
    ("c2d3fdeffa839418", "temporal_hq"),
    ("d50c03da6d935d87", "temporal_hq"),
    ("dbdbf36298727135", "local"),
    ("e8c962358d862e3f", "distant"),
    ("e9c39e7efe3c508d", "temporal_hq"),
    ("f656e96a62bb116b", "temporal_hq"),
    ("fb515ca95d694c18", "temporal_hq"),
    ("ffd9788ba9fec033", "temporal_hq"),
];

const HOST: usize = 0;
const EMPTY: usize = 1;
const SKIP: usize = 2;
const DIRECT: usize = 3;
const INDIRECT: usize = 4;
const FALLBACK: usize = 5;
const LEAN: usize = 6;
const UNBUILT: usize = 7;
static EVENTS: [[AtomicU64; 8]; PROGRAMS.len()] =
    [const { [const { AtomicU64::new(0) }; 8] }; PROGRAMS.len()];

fn slot(hash: &str) -> Option<usize> {
    PROGRAMS.binary_search_by_key(&hash, |(key, _)| *key).ok()
}

fn note(hash: &str, column: usize) {
    if let Some(i) = slot(hash) {
        EVENTS[i][column].fetch_add(1, Relaxed);
    }
}

pub(crate) enum Binding {
    Host,
    Empty,
    Skipped,
}

// A refused walk is not reported by the regular structure binding counters.
pub(crate) fn unbuilt(hash: &str) {
    if enabled() {
        note(hash, UNBUILT);
    }
}
pub(crate) fn binding(hash: &str, kind: Binding) {
    if enabled() {
        note(
            hash,
            match kind {
                Binding::Host => HOST,
                Binding::Empty => EMPTY,
                Binding::Skipped => SKIP,
            },
        );
    }
}

fn command_kind(lean: bool, fallback: bool, structures: bool, indirect: bool) -> usize {
    if lean {
        // v0.7.2 may retry a root signature with the unpromoted translation.
        // That path also bypasses the replacement even when fallback is false.
        LEAN
    } else if fallback || !structures {
        FALLBACK
    } else if indirect {
        INDIRECT
    } else {
        DIRECT
    }
}

// At this point the list has recorded the call after a successful bind.
// Split indirect calls count as one logical command, never as traced rays.
pub(crate) fn fog_view(dword: u32, outcome: usize) {
    if enabled() {
        let i = if dword == 24 { 0 } else { 1 };
        FOG_VIEWS[i][outcome].fetch_add(1, Relaxed);
    }
}
const FOG: [&str; 3] = ["022eb4531da1421b", "d9978c76c746d809", "982f3cccd5c04294"];
static FOG_VIEWS: [[AtomicU64; 3]; 2] = [const { [const { AtomicU64::new(0) }; 3] }; 2];
/// One mutually exclusive CPU observation per recorded fog command. The
/// original view counters include bind attempts, so never join those counts
/// to commands by order, time, or reader role.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
#[repr(usize)]
pub(crate) enum Tile {
    Plain,
    Converted,
    Native,
    #[default]
    Missing,
    Unsupported,
    Unconverted,
    Fallback,
}

const OUTCOMES: usize = Tile::Fallback as usize + 1;
type FogRow = [[AtomicU64; OUTCOMES]; 2];
static FOG_COMMANDS: [FogRow; FOG.len()] =
    [const { [const { [const { AtomicU64::new(0) }; OUTCOMES] }; 2] }; FOG.len()];

fn tile_result(
    enabled: bool,
    fallback: bool,
    expected: u32,
    declared: Option<(u8, u32)>,
    mut tables: impl Iterator<Item = (u8, u32)>,
    observed: Tile,
) -> Tile {
    if fallback {
        return Tile::Fallback;
    }
    let first = tables.next();
    if !enabled && declared.is_none() && first.is_none() {
        return Tile::Plain;
    }
    if !enabled || first != declared || first.map(|p| p.1) != Some(expected) || tables.next().is_some() {
        return Tile::Unconverted;
    }
    observed
}

// Derive legacy totals and the new breakdown from the *same* exchanges.
// A recording thread racing the report cannot split a single command.
fn take_tiles(row: &FogRow) -> ([u64; 2], [u64; OUTCOMES]) {
    let mut counts = [0; 2];
    let mut audit = [0; OUTCOMES];
    for (total, cells) in counts.iter_mut().zip(row) {
        for (outcome, cell) in audit.iter_mut().zip(cells) {
            let n = cell.swap(0, Relaxed);
            *total += n;
            *outcome += n;
        }
    }
    (counts, audit)
}

// Only the three known fog programs enter this lock. Take one snapshot with
// the existing command counters, avoiding cross-thread partial intervals.
#[derive(Clone, Copy, Default)]
struct Grid {
    direct: u64,
    indirect: u64,
    unexpected: u64,
    mixed: bool,
    first: Option<[u32; 3]>,
    largest: Option<u64>,
}
static GRID: std::sync::Mutex<[Grid; 3]> = std::sync::Mutex::new([Grid {
    direct: 0, indirect: 0, unexpected: 0, mixed: false, first: None, largest: None,
}; 3]);

impl Grid {
    fn note(&mut self, groups: Option<[u32; 3]>, threads: Option<[u32; 3]>) {
        let shape_ok = threads == Some([8, 8, 1]);
        let Some(g) = groups else {
            self.indirect += 1;
            self.unexpected += u64::from(!shape_ok);
            return;
        };
        self.direct += 1;
        self.mixed |= *self.first.get_or_insert(g) != g;
        // Multiply axes from a single call, never independent interval peaks.
        let product = g.into_iter().try_fold(1u64, |a, b| a.checked_mul(u64::from(b)));
        if let Some(n) = product.filter(|n| shape_ok && *n != 0) {
            self.largest = Some(n.max(self.largest.unwrap_or_default()));
        } else {
            self.unexpected += 1;
        }
    }

    fn log(&self, shader: &str) {
        if self.direct + self.indirect == 0 { return; }
        let [gx, gy, gz] = self.first.unwrap_or_default();
        // Only the writer has four possible emitters per 8x8 group. This is
        // an upper bound, not occupancy, width*height or a classifier split.
        let bound = self.largest
            .filter(|_| shader == FOG[0] && self.indirect == 0 && self.unexpected == 0)
            .and_then(|n| n.checked_mul(4));
        tracing::info!(shader, direct = self.direct, indirect = self.indirect,
            gx, gy, gz, mixed = self.mixed, unexpected = self.unexpected,
            max_groups = self.largest.unwrap_or_default(), bound_known = bound.is_some(),
            possible_tiles = bound.unwrap_or_default(), "Jjamppong fog grid");
    }
}

#[test]
fn fog_grid_keeps_the_axes_of_each_call_together() {
    let mut grid = Grid::default();
    grid.note(Some([160, 45, 1]), Some([8, 8, 1]));
    grid.note(Some([80, 90, 1]), Some([8, 8, 1]));
    assert!(grid.mixed);
    assert_eq!(grid.largest, Some(7200));
    grid.note(None, Some([8, 8, 1]));
    grid.note(Some([1, 1, 1]), None);
    grid.note(Some([u32::MAX; 3]), Some([8, 8, 1]));
    assert_eq!((grid.direct, grid.indirect, grid.unexpected), (4, 1, 2));
}

pub(crate) fn recorded(p: &HostPipeline, groups: Option<[u32; 3]>, tile: Tile) {
    if !enabled() {
        return;
    }
    let Some(s) = p.stages.first() else {
        return;
    };
    if let Some(i) = FOG.iter().position(|&h| h == s.shader.hash.as_str()) {
        let expected = if i == 0 { 24 } else { 8 };
        let typed = s.plan.tables.iter().any(|t| t.uint_dword == Some(expected));
        let outcome = tile_result(
            larp_shader::emit::fog_uint(),
            s.lean || s.fallback,
            expected,
            s.translated().host.uint_view,
            s.plan.tables.iter().filter_map(|t| t.uint_dword.map(|d| (t.slot, d))),
            tile,
        );
        let mut grid = GRID.lock().unwrap_or_else(|e| e.into_inner());
        grid[i].note(groups, s.translated().threads);
        FOG_COMMANDS[i][usize::from(typed)][outcome as usize].fetch_add(1, Relaxed);
    }
    if !s.plan.structures && !s.heap_structures && !s.fallback && !s.lean && !s.walks_listed {
        return;
    }
    note(
        &s.shader.hash,
        command_kind(s.lean, s.fallback, s.plan.structures || s.heap_structures, groups.is_none()),
    );
}

pub(crate) fn report() {
    if !enabled() {
        return;
    }
    let (tiles, grids) = {
        let mut grid = GRID.lock().unwrap_or_else(|e| e.into_inner());
        (FOG_COMMANDS.each_ref().map(take_tiles), std::mem::take(&mut *grid))
    };
    for (i, grid) in grids.iter().enumerate() {
        grid.log(FOG[i]);
    }
    crate::indirect::fog::report();
    for (i, &([plain, typed], _)) in tiles.iter().enumerate() {
        if (plain | typed) != 0 {
            tracing::info!(shader = %FOG[i], plain, typed, "Jjamppong fog commands");
        }
    }
    for (role, row) in ["writer", "reader"].iter().zip(FOG_VIEWS.iter()) {
        let [converted, native, unsupported] = row.each_ref().map(|c| c.swap(0, Relaxed));
        if (converted | native | unsupported) != 0 {
            tracing::info!(role = %role, converted, native, unsupported, "Jjamppong fog views");
        }
    }
    for (i, &(counts, values)) in tiles.iter().enumerate() {
        if counts != [0, 0] {
            let role = if i == 0 { "writer" } else { "reader" };
            let [plain, converted, native, missing, unsupported, unconverted, fallback] = values;
            tracing::info!(shader = %FOG[i], role = %role, plain, converted, native, missing,
                unsupported, unconverted, fallback, "Jjamppong tile audit");
        }
    }
    for ((hash, family), row) in PROGRAMS.iter().zip(EVENTS.iter()) {
        let [host, empty, skipped, direct, indirect, fallback, lean, unbuilt] =
            row.each_ref().map(|c| c.swap(0, Relaxed));
        if (host | empty | skipped | direct | indirect | fallback | lean | unbuilt) != 0 {
            tracing::info!(shader = %hash, family = %family, host, empty, skipped, direct, indirect, fallback, lean, unbuilt,
                "Jjamppong shadow commands");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tile_commands_require_exactly_one_matching_slot_in_the_requested_mode() {
        for (i, expected) in [24, 8, 8].into_iter().enumerate() {
            let slot = (i as u8, expected);
            let declared = Some(slot);
            let check = |on, fallback, host, plan: &[(u8, u32)], seen| {
                tile_result(on, fallback, expected, host, plan.iter().copied(), seen)
            };
            assert_eq!(check(false, false, None, &[], Tile::Missing), Tile::Plain);
            assert_eq!(check(true, false, None, &[], Tile::Missing), Tile::Unconverted);
            for outcome in [Tile::Native, Tile::Converted, Tile::Unsupported, Tile::Missing, Tile::Unconverted] {
                assert_eq!(check(true, false, declared, &[slot], outcome), outcome);
                assert_eq!(check(true, true, declared, &[slot], outcome), Tile::Fallback);
                assert_eq!(check(false, false, declared, &[slot], outcome), Tile::Unconverted);
                assert_eq!(check(true, false, None, &[slot], outcome), Tile::Unconverted);
                assert_eq!(check(true, false, declared, &[slot, slot], outcome), Tile::Unconverted);
                assert_eq!(check(true, false, declared, &[(9, expected)], outcome), Tile::Unconverted);
                assert_eq!(check(true, false, Some((9, 16)), &[(9, 16)], outcome), Tile::Unconverted);
            }
        }
    }

    #[test]
    fn tile_audit_preserves_legacy_totals_and_separates_both_readers() {
        let rows: [FogRow; 3] = std::array::from_fn(|_| Default::default());
        rows[0][1][Tile::Converted as usize].store(5, Relaxed);
        rows[1][0][Tile::Plain as usize].store(2, Relaxed);
        rows[1][1][Tile::Native as usize].store(3, Relaxed);
        rows[2][1][Tile::Missing as usize].store(1, Relaxed);
        rows[2][0][Tile::Unconverted as usize].store(4, Relaxed);
        assert_eq!(take_tiles(&rows[0]), ([0, 5], [0, 5, 0, 0, 0, 0, 0]));
        assert_eq!(take_tiles(&rows[1]), ([2, 3], [2, 0, 3, 0, 0, 0, 0]));
        assert_eq!(take_tiles(&rows[2]), ([4, 1], [0, 0, 0, 1, 0, 4, 0]));
        assert!(rows.iter().all(|r| take_tiles(r) == ([0, 0], [0; OUTCOMES])));
    }
    #[test]
    fn shadow_programs_sorted_and_distinct() {
        assert!(PROGRAMS.windows(2).all(|w| w[0].0 < w[1].0));
        for (i, (hash, _)) in PROGRAMS.iter().enumerate() {
            assert_eq!(slot(hash), Some(i));
        }
        assert_eq!(slot("3592426e3e9142d8"), None);
        assert_eq!(slot(""), None);
    }
    #[test]
    fn shadow_commands_exclude_fallback_and_non_rt() {
        assert_eq!(command_kind(false, true, true, false), FALLBACK);
        assert_eq!(command_kind(false, false, false, true), FALLBACK);
        assert_eq!(command_kind(false, false, true, true), INDIRECT);
        assert_eq!(command_kind(false, false, true, false), DIRECT);
    }
    #[test]
    fn lean_never_counts_as_a_replacement_dispatch() {
        for has_structures in [false, true] {
            for indirect in [false, true] {
                assert_eq!(command_kind(true, false, has_structures, indirect), LEAN);
            }
        }
    }
}

// CPU telemetry for four replacement shaders, not a claim about executed
// groups, shader branches, texel bits, or the result of a GPU read.
pub(crate) fn uav_enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("JJAM_SHADOW_UAV").as_deref() == Ok("1"))
}

const LOCAL_UAV: [&str; 4] = [
    "002e93a6cc2aa355", "0e64f14fae060d04", "96ccb14ef981fd85", "dbdbf36298727135",
];

// Table 1. Byte offsets 480..672, 32 bytes per table element.
pub(crate) const ENTRIES: [usize; 7] = [15, 16, 17, 18, 19, 20, 21];

#[derive(Default)]
pub(crate) struct AtlasUavs([LocalUav; ENTRIES.len()]);

impl AtlasUavs {
    pub(crate) fn begin(p: &HostPipeline) -> Self {
        let mut out = Self::default();
        out.0[0] = LocalUav::begin(p);
        if out.0[0].program.is_some() {
            for s in &mut out.0[1..] { *s = LocalUav::begin(p); }
        }
        out
    }
    pub(crate) fn wants_list(&self) -> bool { self.0[0].wants_list() }
    pub(crate) fn placed(&mut self, slot: usize, host: &crate::descriptor::host::HostHeap,
        resolved: Result<(&'static str, u32, u32), &'static str>) {
        self.0[slot].placed(host, resolved);
    }
    pub(crate) fn constants(&mut self, values: &[u32]) {
        if self.0[0].program.is_none() { return; }
        for s in &mut self.0 { s.constants(values); }
    }
    pub(crate) fn recorded(&self, list: u64, indirect: bool) {
        if self.0[0].program.is_none() { return; }
        for (slot, s) in self.0.iter().enumerate() { s.recorded(list, indirect, slot); }
    }
}

#[derive(Default)]
pub(crate) struct LocalUav {
    program: Option<usize>,
    state: &'static str,
    table: &'static str,
    base: Option<u32>,
    ticket: Option<crate::descriptor::host::ShadowTicket>,
}

impl LocalUav {
    pub(crate) fn begin(p: &HostPipeline) -> Self {
        let mut out = Self::default();
        if !uav_enabled() { return out; }
        let [stage] = p.stages.as_slice() else { return out };
        let Some(i) = LOCAL_UAV.iter().position(|&h| h == stage.shader.hash.as_str()) else { return out };
        out.program = Some(i);
        out.table = "none";
        let t = stage.translated();
        let mut roots = t.host.user_data.iter().filter(|u| u.index == 5);
        let root = roots.next().is_some_and(|u| u.root == larp_shader::RootType::Table
            && u.slot == 1 && u.dword == 0) && roots.next().is_none();
        let single_list = stage.root_srvs.iter().filter(|s| s.0 == larp_shader::emit::SLOT_TABLES).count() == 1;
        out.state = if stage.lean || stage.fallback || stage.quad || !t.replaced {
            "not_replacement"
        } else if !root || !single_list || !stage.plan.lists || !stage.user_data.is_some_and(|(_, n)| n > 5)
            || p.group_base.is_some_and(|(_, dword)| dword == 5) {
            "interface"
        } else if !stage.promoted_table_uavs.is_empty() || stage.promoted_uav_bundle.is_some() {
            "promoted"
        } else { "missing_list" };
        out
    }

    pub(crate) fn wants_list(&self) -> bool {
        self.program.is_some() && self.state == "missing_list"
    }

    pub(crate) fn placed(&mut self, host: &crate::descriptor::host::HostHeap,
        resolved: Result<(&'static str, u32, u32), &'static str>) {
        match resolved {
            Err(why) => self.state = why,
            Ok((table, base, word)) => {
                self.table = table;
                self.base = Some(base);
                match host.shadow_ticket(word) {
                    Ok(ticket) => { self.ticket = Some(ticket); self.state = "unconfirmed_root"; }
                    Err(why) => self.state = why,
                }
            }
        }
    }

    pub(crate) fn constants(&mut self, values: &[u32]) {
        if self.ticket.is_some() {
            self.state = if self.state == "unconfirmed_root" && self.base.is_some()
                && values.get(5).copied() == self.base { "published" } else { "root_mismatch" };
        }
    }

    fn recorded(&self, list: u64, indirect: bool, slot: usize) {
        let Some(i) = self.program else { return };
        let code = if self.state == "published" {
            self.ticket.as_ref().and_then(|t| t.current())
        } else { None };
        let status = if self.state == "published" && code.is_none() { "changed" } else { self.state };
        let format = code.unwrap_or(0);
        let frame = crate::frame::current();
        let entry = ENTRIES[slot];
        let sample = UAV_COUNTS[slot * LOCAL_UAV.len() + i].lock().unwrap_or_else(|e| e.into_inner())
            .take((status, self.table, format, indirect));
        let Some((seq, known)) = sample else { return };
        let shader = LOCAL_UAV[i];
        let path = if indirect { "indirect" } else { "direct" };
        tracing::info!("JJAM_ATLAS_UAV shader={shader} frame={frame} list={list} seq={seq} path={path} root=1 entry={entry} source={} status={status} format={format} known={known} unknown={}",
            self.table, seq - known);
    }
}

type UavKey = (&'static str, &'static str, u32, bool);
#[derive(Default)]
struct UavCounts { last: Option<UavKey>, total: u64, known: u64, printed: u32 }
static UAV_COUNTS: [std::sync::Mutex<UavCounts>; ENTRIES.len() * LOCAL_UAV.len()] = [const { std::sync::Mutex::new(UavCounts {
    last: None, total: 0, known: 0, printed: 0,
}) }; ENTRIES.len() * LOCAL_UAV.len()];
impl UavCounts {
    fn take(&mut self, key: UavKey) -> Option<(u64, u64)> {
        if self.printed >= 1024 { return None; }
        self.total = self.total.checked_add(1)?;
        self.known += u64::from(key.2 != 0);
        let changed = self.last.replace(key) != Some(key);
        if changed || self.total <= 4 || self.total.is_multiple_of(120) {
            self.printed += 1;
            Some((self.total, self.known))
        } else { None }
    }
}

#[test]
fn shadow_uav_sample_bounds_and_unknowns() {
    let mut counts = UavCounts::default();
    for n in 1..=120 {
        let row = counts.take(("published", "table", 41, true));
        assert_eq!(row, (n <= 4 || n == 120).then_some((n, n)));
    }
    assert_eq!(counts.take(("changed", "table", 0, true)), Some((121, 120)));
    for i in 0..3000 { let _ = counts.take(("published", "own", 41 + (i % 2), true)); }
    assert_eq!(counts.printed, 1024);
}
