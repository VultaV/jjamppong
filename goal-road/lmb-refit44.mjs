// Offline transform. The default path keeps the original recording policy.
// Adapt the readiness check in LMB 42e1644 and 1d8f7e7, rt.rs:1138, to
// Jjamppong's immutable Versions. No copy, heap, or queue policy changes.
import assert from 'node:assert/strict';
import {sha} from './shadow-local.mjs';

export const refit44Pin = 'c864f9a62e86bb214fe292d5f72e1e57a77c42e6e469decccaa3481a035f030f';

const helpers = `
fn refit44_enabled() -> bool {
    static ENABLED: OnceLock<bool> = OnceLock::new();
    *ENABLED.get_or_init(|| std::env::var("JJAM_RT_REFIT_READY").as_deref() == Ok("1"))
}

// A recording is speculative until submitted. Even an identical layout in
// another unsubmitted list cannot establish an in-place update source.
fn refit44_ready<T>(v: &Versions<T>, list: u64, same: impl Fn(&T, &T) -> bool) -> bool {
    let Some(g) = v.latest() else { return false };
    let submitted = v.submitted.as_ref().is_some_and(|s| s.build == g.build);
    (submitted || (list != 0 && g.list == list)) && v.refit_candidates_agree(list, same)
}

fn refit44_source(v: &Versions, list: u64) -> bool {
    refit44_ready(v, list, |a, b| {
        a.gpu == b.gpu && a.size == b.size && a.update_source() == b.update_source()
    })
}

#[derive(Clone, Copy)]
struct Refit44 {
    parent: Option<u64>,
    denied: bool,
}

impl Refit44 {
    // A changed parent cannot be retried with scratch or sparse tiles
    // sized against the previous parent. Do not evict the new owner.
    fn matches<T>(self, v: Option<&Versions<T>>, ready: impl FnOnce(&Versions<T>) -> bool) -> bool {
        let current = v.and_then(Versions::latest).map(|g| g.build);
        self.parent == current && (self.denied || v.is_some_and(ready))
    }
}

// Recording decisions, cumulative since launch. "rebuilt" and "accepted"
// count recorded jobs, not submitted commands or completed GPU work.
static REFIT44_STATS: [AtomicU64; 5] = [const { AtomicU64::new(0) }; 5];

fn refit44_report() {
    if !refit44_enabled() { return; }
    let [checked, denied, raced, rebuilt, accepted] =
        std::array::from_fn(|i| REFIT44_STATS[i].load(Ordering::Relaxed));
    tracing::info!(checked, denied, raced, rebuilt, accepted, "Jjamppong RT refit readiness v1");
}

#[cfg(test)]
mod refit44_tests {
    use super::*;

    fn ready(v: &Versions<u64>, list: u64) -> bool {
        refit44_ready(v, list, |a, b| a == b)
    }

    #[test]
    fn refit44_requires_an_ordered_producer() {
        let mut v = Versions::<u64>::new();
        assert!(!ready(&v, 9));
        let a = v.record_on(64, false, 7);
        assert!(!ready(&v, 9));
        assert!(ready(&v, 7));
        v.submit(&a, false).unwrap();
        assert!(ready(&v, 9));
        let b = v.record_on(64, false, 8);
        // Same allocation, same signature, but the latest source can be cancelled.
        assert!(v.refit_candidates_agree(9, |a, b| a == b));
        assert!(!ready(&v, 9));
        assert!(ready(&v, 8));
        v.take_pending(&b).unwrap();
        assert!(ready(&v, 9));
        let mut unknown = Versions::<u64>::new();
        unknown.record_on(64, false, 0);
        assert!(!ready(&unknown, 0));
    }

    #[test]
    fn refit44_rechecks_generation_and_never_revives_a_declined_refit() {
        let mut v = Versions::<u64>::new();
        let a = v.record_on(64, false, 2);
        v.submit(&a, false).unwrap();
        let checked = Refit44 { parent: Some(a.build), denied: false };
        assert!(checked.matches(Some(&v), |v| ready(v, 7)));
        let later = v.record_on(64, true, 3);
        assert!(!checked.matches(Some(&v), |v| ready(v, 7)));
        let denied = Refit44 { parent: Some(later.build), denied: true };
        v.submit(&later, false).unwrap();
        assert!(!checked.matches(Some(&v), |v| ready(v, 7)));
        assert!(denied.matches(Some(&v), |_| panic!("full build must stay full")));
        let flags = resolved_build_flags(PERFORM_UPDATE | ALLOW_UPDATE, None, false, 1, true);
        assert_eq!(flags & PERFORM_UPDATE, 0);
        assert_eq!(build_write_size(flags, 8192, Some(1024), 1024), None);
        assert_eq!(build_write_size(flags, 8192, Some(1024), 8192), Some(8192));
        assert!(checked_title_scratch(0x1000, 1024, 4096).is_none());
        assert!(needs_blas_slab(false, 1024, 8192));
    }

    #[test]
    fn refit44_rechecks_older_pending_conflicts_even_when_latest_is_submitted() {
        let mut v = Versions::<u64>::new();
        let first = v.record_on(32, false, 1);
        let second = v.record_on(64, false, 2);
        v.submit(&second, false).unwrap();
        assert!(!ready(&v, 3));
        v.take_pending(&first).unwrap();
        assert!(ready(&v, 3));
    }
}
`;

export function refit44(source) {
  assert.equal(sha(source), refit44Pin, 'expected the original bench-lmb-triple rt.rs');
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = s => s.replaceAll('\n', eol);
  function change(before, after, count = 1) {
    const parts = source.split(lines(before));
    assert.equal(parts.length, count + 1, before);
    source = parts.join(lines(after));
  }
  const beforeVersions = 'impl<T> std::ops::Deref for Versions<T> {';
  change(beforeVersions, helpers + '\n' + beforeVersions);
  const job = 'struct Job {';
  change(job, job + '\n    refit44: Option<Refit44>,');
  const init = '    let mut job = Job {';
  change(init, init + '\n        refit44: None,');
  const ordered = '    let ordered_scratches = ordered_scratch_addresses(&scratches);';
  change(ordered, ordered + `
    // recording_id44 validates the title list's table. Query once per
    // update batch, outside MAP and without retaining a host reference.
    let refit44_list = std::cell::OnceCell::new();`);
  const lookup = `                let m = map_read();
                m.as_ref().and_then(|m| m.get(&dest)).and_then(|s| {
                    let flags = resolved_build_flags(job.flags, Some(s.update_source()), job.top, job.geom_sig, amd);
                    (flags & PERFORM_UPDATE != 0).then_some(s.size)
                })`;
  change(lookup, `                let checking = refit44_enabled();
                let id = if checking {
                    *refit44_list.get_or_init(|| {
                        crate::list::recording_id44(list as crate::object::This).unwrap_or(0)
                    })
                } else { 0 };
                let m = map_read();
                let versions = m.as_ref().and_then(|m| m.get(&dest));
                if checking {
                    job.refit44 = Some(Refit44 {
                        parent: versions.and_then(Versions::latest).map(|g| g.build),
                        denied: !versions.is_some_and(|v| refit44_source(v, id)),
                    });
                }
                let size = versions.and_then(|s| {
                    let flags = resolved_build_flags(job.flags, Some(s.update_source()), job.top, job.geom_sig, amd);
                    (flags & PERFORM_UPDATE != 0).then_some(s.size)
                });
                drop(m);
                if let Some(plan) = job.refit44 {
                    REFIT44_STATS[0].fetch_add(1, Ordering::Relaxed);
                    if plan.denied {
                        // Keep the requested flags for normal fallback accounting.
                        // This chooses full scratch and placement, including the
                        // existing sparse span and oversized BLAS slab checks.
                        if REFIT44_STATS[1].fetch_add(1, Ordering::Relaxed) < 4 {
                            tracing::info!(list = id, has_parent = plan.parent.is_some(),
                                "Jjamppong RT refit readiness v1 declined");
                        }
                        None
                    } else { size }
                } else { size }`);
  const placed = 'fn placed(dest: u64, need: u64, top: bool, what: &\'static str) -> Option<Placement> {';
  change(placed, placed + `
    placed_refit44(dest, need, top, what, false)
}

fn placed_refit44(dest: u64, need: u64, top: bool, what: &'static str, preserve: bool) -> Option<Placement> {`);
  change(`        discard(dest);
        None
    };
    match range_at(dest) {`, `        if !preserve { discard(dest); }
        None
    };
    match range_at(dest) {`);
  change('            let Some(placement) = placed(dest, need, job.top, what) else { continue };',
    `            let preserve = job.refit44.is_some_and(|plan| plan.denied);
            let Some(placement) = placed_refit44(dest, need, job.top, what, preserve) else { continue };`);
  // Release only this write on a changed source, just as on a scratch refusal.
  const cancel = `        let i = self.writes.iter().position(|&at| at == dest).expect("claimed job");
        let mut cancelled = Self::new(self.list);
        cancelled.writes.push(self.writes.swap_remove(i));
        None`;
  change(cancel, `        self.cancel_write44(dest);
        None
    }

    fn cancel_write44(&mut self, dest: u64) {
        let i = self.writes.iter().position(|&at| at == dest).expect("claimed job");
        let mut cancelled = Self::new(self.list);
        cancelled.writes.push(self.writes.swap_remove(i));`);
  change('            let previous = current(job.dest);', `            let previous = if let Some(plan) = job.refit44 {
                let map = map_read();
                let v = map.as_ref().and_then(|m| m.get(&job.dest));
                if !plan.matches(v, |v| refit44_source(v, l.id())) {
                    drop(map);
                    access.cancel_write44(job.dest);
                    REFIT44_STATS[2].fetch_add(1, Ordering::Relaxed);
                    continue;
                }
                v.and_then(Versions::latest).cloned()
            } else { current(job.dest) };
            let denied = job.refit44.is_some_and(|plan| plan.denied);`);
  change('let flags = resolved_build_flags(job.flags, source, job.top, geom_sig, amd);',
    'let flags = resolved_build_flags(job.flags, if denied { None } else { source }, job.top, geom_sig, amd);');
  change('discard_previous(job.dest, previous.as_ref());',
    'if !denied { discard_previous(job.dest, previous.as_ref()); }', 5);
  const recheck = '            if m.get(&job.dest).map(|s| s.build) != previous.as_ref().map(|s| s.build) {';
  change(recheck, `            if let Some(plan) = job.refit44
                && !plan.matches(m.get(&job.dest), |v| refit44_source(v, l.id()))
            {
                drop(guard);
                access.cancel_write44(job.dest);
                REFIT44_STATS[2].fetch_add(1, Ordering::Relaxed);
                continue;
            }
` + recheck);
  const record = '            let counter = match (rehydrate, job.top, updating) {';
  change(record, `            if denied {
                REFIT44_STATS[3].fetch_add(1, Ordering::Relaxed);
            } else if job.refit44.is_some() && updating {
                REFIT44_STATS[4].fetch_add(1, Ordering::Relaxed);
            }
` + record);
  change('    anchor_report();', '    anchor_report();\n    refit44_report();');
  return source;
}

// Reuse the validated list lookup. Keep thin-list ordering, but do not mark
// GPU work, advance the indirect epoch or lock draw state merely to read an ID.
export function list44(source){
  assert.equal(sha(source),'82b009fcfd2b85e9c0791f68e20f968d9ed064f28bdf255df77672edeb43953e');
  const eol=source.includes('\r\n')?'\r\n':'\n';
  const start=source.indexOf('    // A title list written down',source.indexOf('pub(crate) fn with_recording<R>'));
  const end=source.indexOf('    host.note_gpu_work();',start);
  const stop=source.indexOf('    Some(f(host, &mut state))',end);
  assert(start>0&&end>start&&stop>end);
  const check=source.slice(start,end).trimEnd();
  const body=source.slice(end,stop).trimEnd().split(eol).map(l=>'    '+l);
  return source.slice(0,start)+[
    '    checked_recording44(this, |list, host| {',...body,
    '        f(host, &mut state)',
    '    })',
    '}',
    '',
    'pub(crate) fn recording_id44(this: This) -> Option<u64> {',
    '    checked_recording44(this, |_, host| host.id())',
    '}',
    '',
    '#[inline]',
    'fn checked_recording44<R>(this: This, f: impl FnOnce(&List, &crate::host::HostList) -> R) -> Option<R> {',
    check,
    '    Some(f(list, host))',
  ].join(eol)+source.slice(stop+'    Some(f(host, &mut state))'.length);
}
