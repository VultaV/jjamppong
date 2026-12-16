// LMB 42e1644 host.rs, object_send (Loom C60). Anchor has plain COM
// references, not pooled leases. Only retain the last reference in a run
// of consecutive cuts of one upload arena, after all copies were recorded.
mod jjam_retain {
    use std::sync::{Mutex, OnceLock};

    pub(super) fn enabled() -> bool {
        static ON: OnceLock<bool> = OnceLock::new();
        *ON.get_or_init(|| std::env::var("JJAM_LMB_RETAIN").as_deref() == Ok("1"))
    }

    #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
    pub(super) struct Counts {
        drains: u64,
        multi: u64,
        matched: u64,
        uploads: u64,
        hosts: u64,
        retired: u64,
        skipped: u64,
    }

    // No keys survive this call. Both COM owners are live during comparison.
    // Queue::cut clones the same mapped ID3D12Resource for disjoint cuts.
    // A skipped owner can drop only while the next clone is still owned by
    // the iterator. The final clone in each run enters the original deferred
    // retirement path as an ID3D12Resource, keeping its reaper and fence tag.
    // Every texture keeps its own hold, even for two writes to one texture.
    pub(super) fn drain<B, H>(
        pairs: impl Iterator<Item = (B, H)>,
        same: impl Fn(&B, &B) -> bool,
        mut retire_buffer: impl FnMut(B),
        mut retire_host: impl FnMut(H),
    ) -> Counts {
        let mut counts = Counts::default();
        let mut pairs = pairs.peekable();
        while let Some((buffer, host)) = pairs.next() {
            counts.uploads += 1;
            if pairs.peek().is_some_and(|(next, _)| same(&buffer, next)) {
                drop(buffer);
                counts.skipped += 1;
            } else {
                retire_buffer(buffer);
                counts.retired += 1;
            }
            retire_host(host);
            counts.hosts += 1;
        }
        counts.drains = u64::from(counts.uploads != 0);
        counts.multi = u64::from(counts.uploads > 1);
        counts.matched = u64::from(counts.skipped != 0);
        counts
    }

    impl Counts {
        fn add(&mut self, batch: Counts) {
            self.drains += batch.drains;
            self.multi += batch.multi;
            self.matched += batch.matched;
            self.uploads += batch.uploads;
            self.hosts += batch.hosts;
            self.retired += batch.retired;
            self.skipped += batch.skipped;
        }
    }

    // One coherent commit per drain, outside all resource handling. No
    // per-upload atomics, resource descriptions, pointer logs or GPU reads.
    fn totals() -> &'static Mutex<Counts> {
        static TOTALS: OnceLock<Mutex<Counts>> = OnceLock::new();
        TOTALS.get_or_init(|| Mutex::new(Counts::default()))
    }

    pub(super) fn record(batch: Counts) {
        totals().lock().unwrap_or_else(|e| e.into_inner()).add(batch);
    }

    // Cumulative since launch. Snapshot under the lock, then log at the
    // existing interval-meter cadence without holding the lock.
    pub(super) fn report() {
        if !enabled() {
            return;
        }
        let n = *totals().lock().unwrap_or_else(|e| e.into_inner());
        tracing::info!(
            "Jjamppong LMB retain v1 drains={} multi={} matched={} uploads={} hosts={} retired={} skipped={}",
            n.drains, n.multi, n.matched, n.uploads, n.hosts, n.retired, n.skipped
        );
    }

    #[cfg(test)]
    mod tests {
        use super::{drain, Counts};
        use std::sync::Arc;

        #[test]
        fn jjam_retain_preserves_every_host_and_the_last_buffer_in_each_run() {
            let a = Arc::new(7);
            let b = Arc::new(7); // Same contents, different owner.
            let weak = Arc::downgrade(&a);
            let inputs = vec![a.clone(), a.clone(), a.clone(), b, a];
            let mut buffers = Vec::new();
            let mut hosts = Vec::new();
            let counts = drain(
                inputs.into_iter().enumerate().map(|(i, owner)| ((i, owner), i)),
                |a, b| Arc::ptr_eq(&a.1, &b.1),
                |b| buffers.push(b),
                |h| {
                    assert!(weak.upgrade().is_some());
                    hosts.push(h);
                },
            );
            assert_eq!(hosts, [0, 1, 2, 3, 4]);
            assert_eq!(buffers.iter().map(|b| b.0).collect::<Vec<_>>(), [2, 3, 4]);
            assert_eq!(counts, Counts {
                drains: 1, multi: 1, matched: 1, uploads: 5, hosts: 5, retired: 3, skipped: 2,
            });
            assert_eq!(weak.strong_count(), 2);
            drop(buffers);
            assert!(weak.upgrade().is_none());
        }

        #[test]
        fn jjam_retain_empty_single_distinct_and_repeated_drains() {
            let mut totals = Counts::default();
            let mut buffers = Vec::new();
            let mut hosts = Vec::new();
            for keys in [vec![], vec![1], vec![1, 2, 1], vec![1, 1], vec![1, 1]] {
                let counts = drain(
                    keys.into_iter().map(|key| (key, 42)),
                    |a, b| a == b,
                    |b| buffers.push(b),
                    |h| hosts.push(h),
                );
                if counts.uploads == 0 {
                    assert_eq!(counts, Counts::default());
                }
                totals.add(counts);
            }
            assert_eq!(buffers, [1, 1, 2, 1, 1, 1]);
            assert_eq!(hosts, [42; 8]);
            assert_eq!(totals, Counts {
                drains: 4, multi: 3, matched: 2, uploads: 8, hosts: 8, retired: 6, skipped: 2,
            });
        }
    }
}
