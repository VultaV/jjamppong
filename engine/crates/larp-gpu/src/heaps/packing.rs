//! CPU-only free-range policy. No movement of existing allocations.
use std::collections::BTreeMap;
use std::ops::Bound::{Excluded, Unbounded};

pub(super) const CHUNK: u64 = 4 << 20;
pub(super) const EXTRA_PROBES: usize = 16;

pub(super) fn geometry_size(raw: &str) -> Option<u64> {
    match raw.trim() {
        "8" => Some(8 << 20),
        "16" => Some(16 << 20),
        "32" => Some(32 << 20),
        _ => None,
    }
}

// The existing allocator chose a heap and its lowest fitting address.
// Only inspect a bounded suffix of that one map, under the original lock.
pub(super) fn pick(
    free: &BTreeMap<u64, u64>,
    request: u64,
    first: (u64, u64),
    tighter: bool,
) -> (u64, u64) {
    debug_assert!(request != 0 && first.1 >= request && free.get(&first.0) == Some(&first.1));
    if !tighter || first.1 == request {
        return first;
    }
    let mut best = first;
    for (&at, &size) in free
        .range((Excluded(first.0), Unbounded))
        .take(EXTRA_PROBES)
    {
        if (request..best.1).contains(&size) {
            best = (at, size);
            if size == request {
                break;
            }
        }
    }
    best
}

pub(super) fn cut(free: &mut BTreeMap<u64, u64>, at: u64, size: u64, len: u64) {
    debug_assert!(len > 0 && size >= len && free.get(&at) == Some(&size));
    free.remove(&at);
    if size > len {
        free.insert(at + len, size - len);
    }
}

pub(super) fn restore(free: &mut BTreeMap<u64, u64>, mut at: u64, mut len: u64) {
    if let Some((&before, &n)) = free.range(..at).next_back()
        && before + n == at
    {
        free.remove(&before);
        at = before;
        len += n;
    }
    if let Some(&n) = free.get(&(at + len)) {
        free.remove(&(at + len));
        len += n;
    }
    free.insert(at, len);
}

#[cfg(test)]
mod tests {
    use super::*;
    const M: u64 = 1 << 20;

    #[test]
    fn geometry_sizes_are_four_mib_chunk_multiples_only() {
        for n in ["8", "16", " 32 "] {
            let size = geometry_size(n).unwrap();
            assert!(size.is_multiple_of(CHUNK) && (2..=8).contains(&(size / CHUNK)));
        }
        for n in ["", "0", "-1", "4", "20", "1024", "16MiB", "8.0"] {
            assert_eq!(geometry_size(n), None);
        }
    }

    #[test]
    fn preserve_a_large_hole_without_relocating_the_live_ranges() {
        for tighter in [false, true] {
            let mut free = BTreeMap::from([(0, 128 * M)]);
            let mut pos = 0;
            for n in [32, 16, 16, 32, 32] {
                let span = free[&pos];
                cut(&mut free, pos, span, n * M);
                pos += n * M;
            }
            assert!(free.is_empty());
            restore(&mut free, 0, 32 * M);
            restore(&mut free, 48 * M, 16 * M);
            let (at, n) = pick(&free, 16 * M, (0, 32 * M), tighter);
            assert_eq!(at, if tighter { 48 * M } else { 0 });
            cut(&mut free, at, n, 16 * M);
            assert_eq!(free.values().any(|s| *s >= 32 * M), tighter);
            restore(&mut free, at, 16 * M);
            for (at, n) in [(64, 32), (32, 16), (96, 32)] {
                restore(&mut free, at * M, n * M);
            }
            assert_eq!(free, BTreeMap::from([(0, 128 * M)]));
        }
    }

    #[test]
    fn equal_gaps_keep_the_earliest_address_and_probes_are_bounded() {
        let mut holes = BTreeMap::from([(0, 8 * M), (16 * M, 5 * M), (24 * M, 5 * M)]);
        assert_eq!(pick(&holes, 4 * M, (0, 8 * M), true), (16 * M, 5 * M));
        assert_eq!(pick(&holes, 4 * M, (0, 8 * M), false), (0, 8 * M));
        holes.clear();
        holes.insert(0, 2 * M);
        for i in 1..=EXTRA_PROBES {
            holes.insert(4 * i as u64 * M, M / 2);
        }
        holes.insert(4 * (EXTRA_PROBES + 1) as u64 * M, M);
        assert_eq!(pick(&holes, M, (0, 2 * M), true), (0, 2 * M));
    }

    #[test]
    fn fragmented_ranges_preserve_64k_alignment_coverage_and_live_ownership() {
        const UNIT: u64 = 65536;
        for tighter in [false, true] {
            let mut live = Vec::<(u64, u64)>::new();
            let mut free = BTreeMap::from([(0, 128 * M)]);
            let mut x = 121_u64;
            for _ in 0..12000 {
                x = x.wrapping_mul(6364136223846793005).wrapping_add(1);
                let len = UNIT * (1 + (x >> 32) % 512);
                if x % 5 < 3
                    && let Some((&at, &n)) = free.iter().find(|&(_, &n)| n >= len)
                {
                    let (p, s) = pick(&free, len, (at, n), tighter);
                    assert!(p.is_multiple_of(UNIT) && s >= len);
                    assert!(live.iter().all(|&(a, l)| a + l <= p || p + len <= a));
                    cut(&mut free, p, s, len);
                    live.push((p, len));
                } else if !live.is_empty() {
                    let (a, l) = live.swap_remove((x as usize >> 8) % live.len());
                    restore(&mut free, a, l);
                }
                let mut all = live.clone();
                all.extend(free.iter().map(|(&at, &n)| (at, n)));
                all.sort_unstable();
                let mut end = 0;
                for (at, n) in all {
                    assert_eq!(at, end);
                    assert!(n > 0);
                    end += n;
                }
                assert_eq!(end, 128 * M);
            }
            for (a, l) in live {
                restore(&mut free, a, l);
            }
            assert_eq!(free, BTreeMap::from([(0, 128 * M)]));
        }
    }
}
