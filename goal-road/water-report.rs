//! Opt-in CPU observations after recording nonempty compute commands. A counter
//! is queue::presented() at observation, not a GPU timestamp or a frame tag.
//! A list may be replayed or discarded. Indirect work may be empty.
use crate::pipeline::host::HostPipeline;
use std::collections::BTreeMap;
use std::sync::{LazyLock, Mutex, OnceLock};

#[inline]
fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("JJAM_WATER_REPORT").as_deref() == Ok("1"))
}

// shaders/replace/*.compute.hlsl, larp-shader/src/emit/by_hash/code.rs
// (TV_Tiled, TV_Tiled_LocalLights, CS_Transmission) and indirect.rs.
const PROGRAMS: [&str; 11] = [
    "07fb4c723c4241ed", // underwater mask combine
    "1aa247ed3653b616", // generate tiles
    "5dc3b25986622949", // tiled
    "6871d6e4b3ac9a10", // transmission volumetrics
    "6f225b641c5b0708", // tiled local lights
    "926c46bab3b86bd6", // submerged
    "a10179ab7eda0dc3", // volume portals only
    "cad2edef5ecea3ba", // transmission
    "d3c330847c597f3c", // underwater mask classify
    "d72397c79be4bd1a", // mask combine, bounds check
    "ecbdc68c0c21db6f", // mask classify, bounds check
];

// Stage::translated() precedence. Water compute needs no RT structure binding.
fn variant(lean: bool, quad: bool, fallback: bool, replaced: bool) -> &'static str {
    match (lean, quad, fallback, replaced) {
        (true, ..) => "lean",
        (_, true, ..) => "quad",
        (_, _, true, _) => "fallback",
        (_, _, _, true) => "replacement",
        _ => "translation",
    }
}

#[derive(Clone, Copy, Eq, PartialEq, Ord, PartialOrd)]
struct Key {
    shader: &'static str,
    variant: &'static str,
    groups: Option<[u32; 3]>,
    limit: u32,
    calls: u32,
}

// Bound memory and log volume even if grids vary every dispatch. Every dropped
// observation invalidates the batch for negative or exact-count claims.
const MAX_KEYS: usize = 64;
const MAX_POINTS: usize = 4096;
#[derive(Default)]
struct Batch {
    rows: BTreeMap<Key, Vec<(u64, u64)>>,
    points: usize,
    dropped: u64,
}

impl Batch {
    fn push(&mut self, key: Key, counter: u64) {
        if self.points >= MAX_POINTS
            || (self.rows.len() >= MAX_KEYS && !self.rows.contains_key(&key))
        {
            self.dropped += 1;
            return;
        }
        let row = self.rows.entry(key).or_default();
        match row.last_mut() {
            Some((last, n)) if *last == counter => *n += 1,
            _ => {
                row.push((counter, 1));
                self.points += 1;
            }
        }
    }
}

// Each triple is [first counter, last counter inclusive, commands per counter].
// Do not span gaps or combine different multiplicities.
fn runs(row: &[(u64, u64)]) -> Vec<[u64; 3]> {
    let mut out: Vec<[u64; 3]> = Vec::new();
    for &(counter, count) in row {
        match out.last_mut() {
            Some([_, last, n]) if last.checked_add(1) == Some(counter) && *n == count => {
                *last = counter;
            }
            _ => out.push([counter, counter, count]),
        }
    }
    out
}

static BATCH: LazyLock<Mutex<Batch>> = LazyLock::new(Mutex::default);

#[inline]
pub(crate) fn recorded(p: &HostPipeline, groups: Option<[u32; 3]>, limit: u32, calls: u32) {
    if !enabled() || !p.compute {
        return;
    }
    let [s] = p.stages.as_slice() else { return };
    let Ok(i) = PROGRAMS.binary_search(&s.shader.hash.as_str()) else {
        return;
    };
    let key = Key {
        shader: PROGRAMS[i],
        variant: variant(s.lean, s.quad, s.fallback, s.translated().replaced),
        groups,
        limit,
        calls,
    };
    let mut batch = BATCH.lock().unwrap_or_else(|e| e.into_inner());
    batch.push(key, crate::queue::presented());
}

// Direct XYZ follows thread conversion. Only X may be split by draw.rs.
// A single call with no group-base support keeps its original X, even if
// larger than PART. Each split call except the last has exactly PART groups.
fn direct_x(x: u32, calls: u32) -> (u32, u32) {
    let part = crate::indirect::PART;
    match (calls, x % part) {
        (1, _) => (x, x),
        (_, 0) => (part, part),
        (_, tail) => (part, tail),
    }
}

// Drain once per host timing report. The same counter can straddle two
// reports. Sum by counter across both, never assign by log order alone.
pub(crate) fn report() {
    if !enabled() {
        return;
    }
    let (batch, at) = {
        let mut b = BATCH.lock().unwrap_or_else(|e| e.into_inner());
        (std::mem::take(&mut *b), crate::queue::presented())
    };
    tracing::info!(
        at,
        keys = batch.rows.len(),
        dropped = batch.dropped,
        "Jjamppong water batch v1"
    );
    for (key, row) in batch.rows {
        let Key {
            shader,
            variant,
            groups,
            limit,
            calls,
        } = key;
        let logical = row.iter().map(|&(_, n)| n).sum::<u64>();
        let counts = runs(&row);
        if let Some([gx, gy, gz]) = groups {
            let (part_x, last_x) = direct_x(gx, calls);
            tracing::info!(at, shader, variant, logical, calls, gx, gy, gz, part_x, last_x,
                counts = ?counts, "Jjamppong water direct v1");
        } else {
            tracing::info!(at, shader, variant, logical, calls, limit,
                counts = ?counts, "Jjamppong water indirect v1");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DIRECT: Key = Key {
        shader: PROGRAMS[3],
        variant: "replacement",
        groups: Some([240, 135, 1]),
        limit: 1,
        calls: 1,
    };

    #[test]
    fn water_split_keeps_whole_and_partial_last_dispatch() {
        let p = crate::indirect::PART;
        assert_eq!(direct_x(p + 1, 1), (p + 1, p + 1));
        assert_eq!(direct_x(p + 1, 2), (p, 1));
        assert_eq!(direct_x(2 * p, 2), (p, p));
    }

    #[test]
    fn water_hashes_and_stage_selection() {
        for (i, hash) in PROGRAMS.iter().enumerate() {
            assert_eq!(PROGRAMS.binary_search(hash), Ok(i));
        }
        assert!(PROGRAMS.binary_search(&"24abbd85477b8da6").is_err()); // vertex
        assert_eq!(variant(false, false, false, false), "translation");
        assert_eq!(variant(false, false, false, true), "replacement");
        assert_eq!(variant(false, false, true, false), "fallback");
        assert_eq!(variant(true, false, true, false), "lean");
        assert_eq!(variant(false, true, false, true), "quad");
    }

    #[test]
    fn water_counter_gaps_multiplicity_and_routes_survive() {
        let mut batch = Batch::default();
        for counter in [5, 6, 8, 8, 9, 9, 10] {
            batch.push(DIRECT, counter);
        }
        batch.push(
            Key {
                groups: None,
                limit: 4,
                ..DIRECT
            },
            10,
        );
        batch.push(
            Key {
                groups: Some([135, 240, 1]),
                ..DIRECT
            },
            10,
        );
        batch.push(
            Key {
                variant: "lean",
                ..DIRECT
            },
            10,
        );
        assert_eq!(batch.rows.len(), 4);
        assert_eq!(
            runs(&batch.rows[&DIRECT]),
            [[5, 6, 1], [8, 9, 2], [10, 10, 1]]
        );
        assert_eq!(batch.dropped, 0);
        let previous = std::mem::take(&mut batch);
        batch.push(DIRECT, 10);
        assert_eq!(previous.rows[&DIRECT].last(), Some(&(10, 1)));
        assert_eq!(batch.rows[&DIRECT], [(10, 1)]);
    }

    #[test]
    fn water_excess_grids_and_points_mark_incomplete_batches() {
        let mut batch = Batch::default();
        for x in 1..=MAX_KEYS as u32 + 1 {
            batch.push(
                Key {
                    groups: Some([x, 1, 1]),
                    ..DIRECT
                },
                1,
            );
        }
        assert_eq!(batch.rows.len(), MAX_KEYS);
        assert_eq!(batch.dropped, 1);
        let mut batch = Batch::default();
        for i in 0..=MAX_POINTS as u64 {
            batch.push(DIRECT, i);
        }
        assert_eq!(batch.points, MAX_POINTS);
        assert_eq!(batch.dropped, 1);
    }
}
