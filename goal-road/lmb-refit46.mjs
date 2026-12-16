// Local, source-pinned extension of trial 45. No staging or launch side effects.
import assert from 'node:assert/strict';
import {sha} from './shadow-local.mjs';

export const refit46Pin = '389bc07656e60ce5cc357c9da4ac95c451a45fde22bedf38c1324f4267d945a1';

const helpers = `
fn scratch46_enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    refit44_enabled() && *ON.get_or_init(|| std::env::var("JJAM_RT_REFIT_SCRATCH").as_deref() == Ok("1"))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(usize)]
enum Reason46 {
    Short, Missing, Unowned, Unaligned, Invalid, Placement, Limit, Allocation, Address,
    Claim, Raced, Other, Buffers, Bytes, Emitted,
}
static SCRATCH46: [AtomicU64; 15] = [const { AtomicU64::new(0) }; 15];
fn count46(reason: Reason46, n: u64) {
    SCRATCH46[reason as usize].fetch_add(n, Ordering::Relaxed);
}

// Only a qualified short range creates a ticket. One terminal result per
// candidate even on an early return (e.g. missing list or failed decoder).
struct Ticket46(std::cell::Cell<Reason46>);
impl Drop for Ticket46 {
    fn drop(&mut self) {
        count46(self.0.get(), 1);
    }
}

impl Job {
    fn outcome46(&self, reason: Reason46) {
        if let Some(ticket) = &self.scratch46 { ticket.0.set(reason); }
    }
}

fn report46() {
    if !scratch46_enabled() { return; }
    let [short, missing, unowned, unaligned, invalid, placement, limit, allocation, address,
        claim, raced, other, buffers, bytes, emitted] =
        std::array::from_fn(|i| SCRATCH46[i].load(Ordering::Relaxed));
    tracing::info!(short, missing, unowned, unaligned, invalid, placement, limit, allocation,
        address, claim, raced, other, buffers, bytes, emitted, "Jjamppong RT refit scratch v1");
}

// These cases are disjoint except Invalid, which is a subset of Short.
// The original console range must still accommodate the requested refit.
fn classify46(gpu: u64, range: u64, full: u64, update: u64) -> Option<Reason46> {
    if gpu == 0 { Some(Reason46::Missing) }
    else if !gpu.is_multiple_of(256) { Some(Reason46::Unaligned) }
    else if range >= full { None }
    else if range == 0 || range < update { Some(Reason46::Invalid) }
    else { Some(Reason46::Short) }
}

// One private buffer per ordinary build batch, with non-overlapping offsets.
// Keep the candidate within the existing placed-buffer size limit.
const LIMIT46: u64 = 32 << 20;
fn scratch46_end(offset: u64, need: u64) -> Option<u64> {
    if !offset.is_multiple_of(256) || need == 0 { return None; }
    offset.checked_add(need.checked_next_multiple_of(256)?).filter(|n| *n <= LIMIT46)
}
fn valid_address46(base: u64, len: u64) -> bool {
    base != 0 && base.is_multiple_of(256) && base.checked_add(len).is_some()
}

// Do this before acquiring any write claims. A failed reservation can
// remove just the extra jobs. Never cancel adjacent title builds.
fn reserve46(jobs: &mut Vec<Job>) -> Option<(ID3D12Resource, u64)> {
    let mut bytes = 0;
    jobs.retain(|j| {
        if j.scratch46.is_none() { return true; }
        let Some(end) = scratch46_end(bytes, j.scratch_size(false)) else {
            j.outcome46(Reason46::Limit);
            return false;
        };
        bytes = end;
        true
    });
    if bytes == 0 { return None; }
    let reason = if let Some(resource) = buffer(bytes, D3D12_RESOURCE_STATE_UNORDERED_ACCESS, "ray tracing scratch") {
        // SAFETY: resource is a live, private UAV buffer of exactly this range.
        let base = unsafe { resource.GetGPUVirtualAddress() };
        if valid_address46(base, bytes) {
            count46(Reason46::Buffers, 1);
            count46(Reason46::Bytes, bytes);
            return Some((resource, bytes));
        }
        Reason46::Address
    } else { Reason46::Allocation };
    jobs.retain(|j| {
        if j.scratch46.is_none() { return true; }
        j.outcome46(reason);
        false
    });
    None
}

#[cfg(test)]
mod refit46_tests {
    use super::*;

    #[test]
    fn refit46_only_aligned_valid_short_ranges() {
        assert_eq!(classify46(0, 256, 512, 256), Some(Reason46::Missing));
        assert_eq!(classify46(257, 256, 512, 256), Some(Reason46::Unaligned));
        assert_eq!(classify46(256, 0, 512, 0), Some(Reason46::Invalid));
        assert_eq!(classify46(256, 255, 512, 256), Some(Reason46::Invalid));
        assert_eq!(classify46(256, 256, 512, 256), Some(Reason46::Short));
        assert_eq!(classify46(256, 512, 512, 256), None);
        assert_eq!(classify46(256, 768, 512, 256), None);
    }

    #[test]
    fn refit46_batch_capacity_and_address_checks() {
        let first = scratch46_end(0, 257).unwrap();
        assert_eq!(first, 512);
        assert_eq!(scratch46_end(first, 1), Some(768));
        assert_eq!(scratch46_end(0, 0), None);
        assert_eq!(scratch46_end(1, 256), None);
        assert_eq!(scratch46_end(0, u64::MAX), None);
        assert_eq!(scratch46_end(u64::MAX - 255, 256), None);
        assert_eq!(scratch46_end(LIMIT46 - 256, 256), Some(LIMIT46));
        assert_eq!(scratch46_end(LIMIT46 - 256, 257), None);
        assert!(valid_address46(256, LIMIT46));
        assert!(!valid_address46(0, LIMIT46));
        assert!(!valid_address46(257, LIMIT46));
        assert!(!valid_address46(u64::MAX - 255, 256));
    }

    #[test]
    fn refit46_mixed_addresses_order_overlaps() {
        let mut batch = BuildBatch::default();
        assert!(!batch.push(false, 0x1000, 256, 0x8000, 257));
        assert!(!batch.push(false, 0x1100, 256, 0x9000, 256));
        assert!(!batch.push(false, 0x1200, 256, 0x8000 + scratch46_end(0, 257).unwrap(), 256));
        assert!(batch.push(false, 0x1300, 256, 0x8000, 1));
        assert!(batch.push(true, 0x1400, 256, 0x9000, 256));
    }
}
`;

export function refit46(source) {
  assert.equal(sha(source), refit46Pin, 'expected original bench-lmb-refit45 rt.rs');
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  function change(before, after, count = 1) {
    const parts = source.split(before.replaceAll('\n', eol));
    assert.equal(parts.length, count + 1, before);
    source = parts.join(after.replaceAll('\n', eol));
  }
  const anchor = 'fn refit44_enabled() -> bool {';
  change(anchor, helpers + '\n' + anchor);
  change('    refit44_report();', '    refit44_report();\n    report46();');
  change('    refit44: Option<Refit44>,', '    refit44: Option<Refit44>,\n    scratch46: Option<Ticket46>,');
  change('        refit44: None,', '        refit44: None,\n        scratch46: None,');
  change('    /// and the layer\'s own is used.', '    /// and the layer\'s own is used. A ticket also selects private scratch for a guarded rebuild.');
  change(`            let Some(scratch) = title_scratch(scratches[i as usize], &ordered_scratches, scratch_need) else { continue };
            let preserve = job.refit44.is_some();
            let Some(placement) = placed_refit44(dest, need, job.top, what, preserve) else { continue };
            job.placement = placement;
            job.scratch = Some(scratch);`, `            let at = scratches[i as usize];
            let selected = if job.refit44.is_some_and(|p| p.denied) && scratch46_enabled() {
                lookup46(at, &ordered_scratches, scratch_need, Some(job.scratch_size(true)))
            } else {
                title_scratch(at, &ordered_scratches, scratch_need).map(Some)
            };
            let Some(scratch) = selected else { continue };
            if scratch.is_none() {
                job.scratch46 = Some(Ticket46(std::cell::Cell::new(Reason46::Other)));
            }
            let preserve = job.refit44.is_some();
            let Some(placement) = placed_refit44(dest, need, job.top, what, preserve) else {
                job.outcome46(Reason46::Placement);
                continue;
            };
            job.placement = placement;
            job.scratch = scratch;`);
  const lookup = 'fn title_scratch(at: u64, all: &[u64], need: u64) -> Option<(u64, u64)> {';
  change(lookup + '\n    if at == 0 {', lookup + `
    lookup46(at, all, need, None).flatten()
}

// Outer None refuses the job. Inner None selects private scratch only.
fn lookup46(at: u64, all: &[u64], need: u64, update: Option<u64>) -> Option<Option<(u64, u64)>> {
    if at == 0 {
        if update.is_some() { count46(Reason46::Missing, 1); }`);
  const notOwned = '        C[C_SCRATCH_NOT_OWNED].fetch_add(1, Ordering::Relaxed);';
  change(notOwned, '        if update.is_some() { count46(Reason46::Unowned, 1); }\n' + notOwned);
  change(`    let scratch = checked_title_scratch(copy.gpu(at), range, need)?;
    COPIES.with(|c| c.borrow_mut().push((copy, at, range)));
    Some(scratch)`, `    let gpu = copy.gpu(at);
    if let Some(update) = update && let Some(reason) = classify46(gpu, range, need, update) {
        count46(reason, 1);
        if reason == Reason46::Short { return Some(None); }
        if reason == Reason46::Invalid { count46(Reason46::Short, 1); }
    }
    let scratch = checked_title_scratch(gpu, range, need)?;
    COPIES.with(|c| c.borrow_mut().push((copy, at, range)));
    Some(Some(scratch))`);
  const claim = '    // Claim the writes before preparing instance arrays. An outstanding';
  change(claim, `    let private46 = if !rehydrate && scratch46_enabled() && jobs.iter().any(|j| j.scratch46.is_some()) {
        reserve46(&mut jobs)
    } else { None };
` + claim);
  change('        jobs.retain(|j| access.write(&mut active, j.dest));', `        jobs.retain(|j| {
            let ok = access.write(&mut active, j.dest);
            if !ok { j.outcome46(Reason46::Claim); }
            ok
        });`);
  change('REFIT44_STATS[2].fetch_add(1, Ordering::Relaxed);',
    'REFIT44_STATS[2].fetch_add(1, Ordering::Relaxed);\n                job.outcome46(Reason46::Raced);', 2);
  change('                None => Err(scratch_len),', `                None if rehydrate => Err(scratch_len),
                None => {
                    let fits = scratch46_end(scratch_len, need).is_some_and(|end| {
                        private46.as_ref().is_some_and(|(_, capacity)| end <= *capacity)
                    });
                    if !denied || updating || job.scratch46.is_none() || !fits {
                        reject45(job.dest, &mut access);
                        continue;
                    }
                    Err(scratch_len)
                }`);
  change('    } else {\n        let Some(scratch) = buffer(scratch_len, D3D12_RESOURCE_STATE_UNORDERED_ACCESS, "ray tracing scratch") else {',
    `    } else if !rehydrate {
        // Each accepted offset was checked against this exact reservation.
        private46.map(|(resource, _)| resource)
    } else {
        let Some(scratch) = buffer(scratch_len, D3D12_RESOURCE_STATE_UNORDERED_ACCESS, "ray tracing scratch") else {`);
  const emit = '            if jobs[*k].refit44.is_some() { REFIT45[0].fetch_add(1, Ordering::Relaxed); }';
  change(emit, emit + '\n            jobs[*k].outcome46(Reason46::Emitted);');
  return source;
}
