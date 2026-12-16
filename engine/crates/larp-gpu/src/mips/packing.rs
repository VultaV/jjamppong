//! Optional kept-mip victim selection. The iterator is the existing kept
//! index, oldest first. No resource handles, allocation, driver calls or
//! extra locks here. Never change the size of the current eviction.
const LOOK: usize = 32;

#[derive(Default)]
pub(super) struct Picker {
    heap: u64,
    bytes: u64,
    // Age tokens, not names or heap references. A hit, replacement or
    // sparse pass invalidates a pending entry without an extra index.
    pending: [Option<u64>; 2],
}

impl Picker {
    pub(super) fn select(
        &mut self,
        mut cold: impl Iterator<Item = (u64, u64, u64)>,
    ) -> Option<u64> {
        let Some((oldest, heap, bytes)) = cold.next() else {
            *self = Self::default();
            return None;
        };
        let next = self.pending[0].filter(|_| bytes == self.bytes && bytes != 0);
        if next == Some(oldest) && heap == self.heap {
            self.pending = [self.pending[1], None];
            return Some(oldest);
        }
        // Gather a fresh pair in the same pass in case the old plan is stale.
        let mut plan = [None; 2];
        let mut count = 0;
        if bytes != 0 && (heap != 0 || next.is_some()) {
            for (age, id, size) in cold.take(LOOK - 1) {
                if Some(age) == next && id == self.heap && size == self.bytes {
                    self.pending = [self.pending[1], None];
                    return Some(age);
                }
                if heap != 0 && id == heap && bytes == size && count < 2 {
                    plan[count] = Some(age);
                    count += 1;
                }
                if count == 2 && next.is_none() {
                    break;
                }
            }
        }
        *self = Self {
            heap,
            bytes,
            pending: plan,
        };
        Some(oldest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn order(rows: &[(u64, u64)]) -> Vec<u64> {
        let mut entries: Vec<_> = rows
            .iter()
            .enumerate()
            .map(|(i, &(id, n))| (i as u64, id, n))
            .collect();
        let mut picker = Picker::default();
        let mut out = Vec::new();
        while let Some(age) = picker.select(entries.iter().copied()) {
            out.push(age);
            entries.remove(entries.iter().position(|row| row.0 == age).unwrap());
        }
        out
    }

    #[test]
    fn never_skips_oldest_three_times() {
        assert_eq!(
            order(&[(1, 8), (2, 8), (1, 8), (1, 8), (1, 8), (2, 8)]),
            [0, 2, 3, 1, 5, 4]
        );
    }

    #[test]
    fn oldest_size_is_the_budget_and_zero_is_not_a_pool() {
        assert_eq!(order(&[(7, 8), (3, 1), (7, 8), (7, 1)]), [0, 1, 2, 3]);
        assert_eq!(order(&[(0, 4), (1, 4), (0, 4)]), [0, 1, 2]);
        assert_eq!(order(&[(9, 0), (8, 0), (9, 0)]), [0, 1, 2]);
    }

    #[test]
    fn hit_supersede_or_changed_placement_do_not_resurrect_a_victim() {
        for changed in [(9, 7, 8), (3, 0, 8), (3, 8, 8), (3, 7, 4)] {
            let mut p = Picker::default();
            assert_eq!(
                p.select([(1, 7, 8), (2, 8, 8), (3, 7, 8)].into_iter()),
                Some(1)
            );
            assert_eq!(p.select([(2, 8, 8), changed].into_iter()), Some(2));
        }
    }

    #[test]
    fn age_window_includes_32_but_never_33() {
        for at in [32, 33] {
            let mut p = Picker::default();
            let row = |i| (i, if i == at { 1 } else { i }, 1);
            assert_eq!(
                p.select((1..=at).map(row).chain(std::iter::once_with(|| panic!()))),
                Some(1)
            );
            assert_eq!(
                p.select((2..=at).map(row)),
                Some(if at == 32 { 32 } else { 2 })
            );
        }
    }
}
