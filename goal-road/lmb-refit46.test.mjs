import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {refit46, refit46Pin} from './lmb-refit46.mjs';
import {sha} from './shadow-local.mjs';

const src = readFileSync(new URL('../bench-lmb-refit45/crates/larp-gpu/src/rt.rs', import.meta.url), 'utf8');
const out = refit46(src);
function ordered(...terms) {
  let pos = 0;
  for (const term of terms) {
    const found = out.indexOf(term, pos);
    assert.notEqual(found, -1, term);
    pos = found + term.length;
  }
}
function unchanged(start, end) {
  const first = src.indexOf(start);
  const last = src.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first && out.includes(src.slice(first, last)), start);
}

test('pins the release 45 source and transforms only once', () => {
  assert.equal(sha(src), refit46Pin);
  assert.equal(sha(out), '23872fb47c4f64546b41eae67671bf76d7c0d9ff5cef7562ce12d1ee65b5679e');
  assert.throws(() => refit46(src + '\n'), /bench-lmb-refit45/);
  assert.throws(() => refit46(out), /bench-lmb-refit45/);
  assert.equal(out, refit46(src));
});

test('requires both switches and a guarded full rebuild', () => {
  assert.match(out, /refit44_enabled\(\) && \*ON.get_or_init\(\|\| std::env::var\("JJAM_RT_REFIT_SCRATCH"\).as_deref\(\) == Ok\("1"\)\)/);
  ordered('pub(crate) fn built(', 'size_job(ready, &mut job);', 'if plan.denied {',
    'let (need, what) = match standing', 'let scratch_need = job.scratch_size(standing.is_some());',
    'job.refit44.is_some_and(|p| p.denied) && scratch46_enabled()', 'lookup46(at, &ordered_scratches, scratch_need, Some(job.scratch_size(true)))',
    'title_scratch(at, &ordered_scratches, scratch_need).map(Some)', 'let Some(scratch) = selected else { continue };',
    'job.scratch46 = Some(Ticket46', 'placed_refit44(dest, need, job.top, what, preserve)', 'job.scratch = scratch;');
  unchanged('fn refit44_enabled()', 'impl<T> std::ops::Deref for Versions<T>');
  unchanged('pub(crate) fn rehydrated(', 'pub(crate) fn copied(');
});

test('only an owned aligned short range can select private scratch', () => {
  ordered('fn lookup46(', 'if at == 0 {', 'return None;', 'crate::shadow::find(at, 1).filter(|c| c.owned())',
    'return None;', 'copy.left(at)', 'scratch_range(all, at, left)', 'copy.gpu(at)', 'classify46(gpu, range, need, update)',
    'if reason == Reason46::Short { return Some(None); }', 'checked_title_scratch(gpu, range, need)?;',
    'COPIES.with(', 'Some(Some(scratch))');
  ordered('fn classify46(', 'if gpu == 0', '!gpu.is_multiple_of(256)', 'range >= full', 'range == 0 || range < update',
    'Some(Reason46::Invalid)', 'Some(Reason46::Short)');
  unchanged('fn checked_title_scratch(', 'fn title_scratch(');
});

test('checks alignment, overflow and budget before claims and isolates allocation failures', () => {
  ordered('fn scratch46_end(', 'checked_add(need.checked_next_multiple_of(256)?)', '*n <= LIMIT46',
    'fn valid_address46(', 'base.checked_add(len).is_some()', 'fn reserve46(', 'if j.scratch46.is_none() { return true; }',
    'j.outcome46(Reason46::Limit);', 'buffer(bytes, D3D12_RESOURCE_STATE_UNORDERED_ACCESS', 'valid_address46(base, bytes)',
    'return Some((resource, bytes));', 'Reason46::Address', 'Reason46::Allocation',
    'if j.scratch46.is_none() { return true; }', 'j.outcome46(reason);');
  ordered('fn record_jobs(', 'if !rehydrate && scratch46_enabled()', 'reserve46(&mut jobs)',
    'let mut access = ListAccess::new(l.id())', 'access.write(&mut active, j.dest)',
    'if !plan.matches(v,', 'let flags = resolved_build_flags(job.flags, if denied { None } else { source }',
    'access.recheck_scratch(', 'None if rehydrate => Err(scratch_len)', 'end <= *capacity',
    'if !denied || updating || job.scratch46.is_none() || !fits', 'reject45(job.dest, &mut access);',
    'if let Some(plan) = job.refit44', '!plan.matches(m.get(&job.dest)', 'scratch_len += need.max(1).next_multiple_of(256)',
    'recording.put(', 'private46.map(|(resource, _)| resource)', 'buffer(scratch_len, D3D12_RESOURCE_STATE_UNORDERED_ACCESS');
});

test('preserves mixed resource barriers, generation checks and lifetime', () => {
  unchanged('        let title_scratch = build_memory.iter().any(', '            if jobs[*k].refit44.is_some()');
  unchanged('        // Also order the shared position/instance pool', '    drop(jobs);');
  unchanged('impl BuildBatch {', 'fn collect_build_resource(');
  assert.equal(out.match(/job\.outcome46\(Reason46::Raced\)/g).length, 2);
  ordered('l4.BuildRaytracingAccelerationStructure(desc,', 'jobs[*k].outcome46(Reason46::Emitted)',
    'l4.ResourceBarrier(&after)', 'recording.attach(l)', 'l.keep(scratch);', 'drop(jobs);');
});

test('paired cumulative report is opt-in and Rust tests are embedded', () => {
  const fields = 'short missing unowned unaligned invalid placement limit allocation address claim raced other buffers bytes emitted';
  const body = /fn report46\(\) \{([\s\S]*?)\n\}/.exec(out)[1].replace(/\s+/g,' ');
  assert.ok(body.includes('if !scratch46_enabled() { return; }'));
  assert.ok(body.includes('tracing::info!(' + fields.split(' ').join(', ') + ', "Jjamppong RT refit scratch v1")'));
  assert.match(out, /refit44_report\(\);\s*report46\(\);/);
  assert.equal(out.match(/#\[test\]\s+fn refit46_/g).length, 3);
});
