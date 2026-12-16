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
