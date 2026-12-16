//! Observe DISCARD entries for title textures entering a defined layout.
//! These are CPU records before remapping. They do not establish aliasing,
//! a GPU write, an eligible clear, or a connection to the active water pass.
//! Cumulative totals can straddle samples on concurrent recording threads.
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering::Relaxed};

const PERIOD_MS: u64 = 10_000;
const OTHER: usize = 32;
// A row contains the original layout (32 groups any values >= 32), then
// whole, single-index, explicit-range, UAV-only, RTV, depth/UAV, multi-mip.
// The first three counts partition entries. The last four can overlap.
const COLUMNS: usize = 7;
type Counts = [AtomicU64; COLUMNS];
static ROWS: [Counts; OTHER + 1] = [const { [const { AtomicU64::new(0) }; COLUMNS] }; OTHER + 1];
static NEXT_MS: AtomicU64 = AtomicU64::new(0);

#[inline]
pub(crate) fn enabled() -> bool {
    // The launch environment is fixed. Races on the first read are harmless.
    static STATE: AtomicU8 = AtomicU8::new(0);
    match STATE.load(Relaxed) {
        0 => {
            let on = std::env::var("JJAM_LMB_REPORT").as_deref() == Ok("1");
            STATE.store(if on { 2 } else { 1 }, Relaxed);
            on
        }
        state => state == 2,
    }
}

fn note(row: &Counts, sub: [u32; 6], flags: u32, shape: [u32; 3], depth_uav: bool) {
    // D3D12_BARRIER_SUBRESOURCE_RANGE uses a flat index when NumMipLevels
    // is zero. In that encoding UINT_MAX selects the entire texture.
    let scope = match (sub[0], sub[1]) {
        (u32::MAX, 0) => 0,
        (_, 0) => 1,
        _ => 2,
    };
    row[scope].fetch_add(1, Relaxed);
    // Cached D3D12_RESOURCE_FLAGS. Exclude depth and render targets from
    // UAV-only even if the unordered-access bit is also set.
    for (column, present) in [
        (3, flags & 7 == 4),
        (4, flags & 1 != 0),
        (5, depth_uav),
        (6, shape[0] > 1),
    ] {
        if present {
            row[column].fetch_add(1, Relaxed);
        }
    }
}

fn due(next: &AtomicU64, now: u64) -> bool {
    let at = next.load(Relaxed);
    if at > now {
        return false;
    }
    // Record the first deadline without printing an almost empty report.
    next.compare_exchange(at, now.saturating_add(PERIOD_MS), Relaxed, Relaxed).is_ok() && at != 0
}

pub(crate) fn observe(layout: u32, sub: [u32; 6], flags: u32, shape: [u32; 3], depth_uav: bool) {
    note(&ROWS[(layout as usize).min(OTHER)], sub, flags, shape, depth_uav);
    let ms = crate::host::now_ms();
    if due(&NEXT_MS, ms) {
        report(ms);
    }
}

#[cold]
fn report(ms: u64) {
    let mut rows = Vec::new();
    for (layout, row) in ROWS.iter().enumerate() {
        let values = row.each_ref().map(|c| c.load(Relaxed));
        if values[..3] != [0; 3] {
            let [whole, single, ranged, uav_only, rtv, depth_uav, multi_mip] = values;
            rows.push([layout as u64, whole, single, ranged, uav_only, rtv, depth_uav, multi_mip]);
        }
    }
    tracing::info!(ms, cumulative = true, rows = ?rows, "Jjamppong LMB discard v1");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_recording_thread_can_emit_per_period() {
        let next = AtomicU64::new(0);
        for now in [0, 1, 9_999] {
            assert!(!due(&next, now));
        }
        assert!(due(&next, 10_000));
        assert!(!due(&next, 10_000));
        assert!(due(&next, 35_000));
        assert!(!due(&next, 34_999));
        assert!(!due(&next, 44_999));
        assert!(due(&next, 45_000));
    }

    #[test]
    fn flat_indices_and_explicit_ranges_keep_distinct_scopes() {
        let row: Counts = [const { AtomicU64::new(0) }; COLUMNS];
        note(&row, [u32::MAX, 0, 0, 0, 0, 0], 4, [1, 1, 1], false);
        note(&row, [5, 0, 0, 0, 0, 0], 5, [6, 1, 1], false);
        note(&row, [0, 1, 0, 1, 0, 1], 6, [1, 1, 2], true);
        note(&row, [0, 5, 0, 2, 0, 1], 0, [5, 2, 1], false);
        assert_eq!(row.map(AtomicU64::into_inner), [1, 1, 2, 1, 1, 1, 2]);
    }
}
