import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {sha} from './shadow-local.mjs';
import {refit44, refit44Pin, list44} from './lmb-refit44.mjs';

const src = readFileSync(new URL('../bench-lmb-triple/crates/larp-gpu/src/rt.rs', import.meta.url), 'utf8');
const result = refit44(src);
const ordered = (...strings) => {
  let start = 0;
  for (const text of strings) {
    const found = result.indexOf(text, start);
    assert.notEqual(found, -1, text);
    start = found + text.length;
  }
};

test('pins original and rejects replay or drift', () => {
  assert.equal(sha(src), refit44Pin);
  assert.throws(() => refit44(result), /original bench-lmb-triple/);
  assert.throws(() => refit44(src + '\n'), /original bench-lmb-triple/);
  assert.equal(refit44(src), result);
});

test('gate is opt in and covers requested updates only', () => {
  assert.equal(result.match(/JJAM_RT_REFIT_READY/g).length, 1);
  assert.match(result, /var\("JJAM_RT_REFIT_READY"\)\.as_deref\(\) == Ok\("1"\)/);
  assert.match(result, /\(submitted \|\| \(list != 0 && g.list == list\)\) && v.refit_candidates_agree\(list, same\)/);
  ordered('let mut job = Job {', 'refit44: None,');
  ordered('let standing = if job.flags & PERFORM_UPDATE != 0 {', 'let checking = refit44_enabled();',
    'let id = if checking {', 'crate::list::recording_id44(', 'let m = map_read();',
    'if checking {', 'job.refit44 = Some(Refit44 {', 'denied: !versions.is_some_and(');
  assert.match(result, /fn placed\([^\n]+\{\s*placed_refit44\(dest, need, top, what, false\)/);
  for (const segment of ['pub(crate) fn rehydrated(', 'pub(crate) fn copied(']) {
    const start = src.indexOf(segment);
    assert.notEqual(start, -1, segment);
    const end = src.indexOf('\n}', start);
    assert.ok(result.includes(src.slice(start, end + 2)));
  }
});

test('declines before scratch and placement, checks again before publication', () => {
  ordered('pub(crate) fn built(', 'size_job(ready, &mut job);', 'if plan.denied {',
    'None', 'let (need, what) = match standing', 'job.info.ResultDataMaxSizeInBytes',
    'job.scratch_size(standing.is_some())', 'title_scratch(', 'placed_refit44(dest, need, job.top, what, preserve)',
    'let previous = if let Some(plan) = job.refit44', 'if !plan.matches(v,', 'access.cancel_write44(job.dest);',
    'resolved_build_flags(job.flags, if denied { None } else { source }', 'job.scratch_size(updating)',
    'access.recheck_scratch(', 'build_write_size(flags, info.ResultDataMaxSizeInBytes, standing, capacity)',
    'let mut guard = map();', '&& !plan.matches(m.get(&job.dest)', 'drop(guard);',
    'access.cancel_write44(job.dest);', 'if m.get(&job.dest).map(|s| s.build) !=',
    'crate::tile_log::Event::RefitConflict', 'recording.put(', 'REFIT44_STATS[3].fetch_add');
  assert.equal(result.match(/if !denied \{ discard_previous\(job.dest, previous.as_ref\(\)\); \}/g).length, 5);
  assert.match(result, /if !preserve \{ discard\(dest\); \}/);
  assert.match(result, /fn refit44_rechecks_generation_and_never_revives_a_declined_refit/);
  assert.match(result, /anchor_report\(\);\s*refit44_report\(\);/);
});

test('reading a list id checks the original table without recording extra GPU work',()=>{
  const src=readFileSync(new URL('../bench-lmb-triple/crates/larp-gpu/src/list.rs',import.meta.url),'utf8');
  const changed=list44(src);
  const block=changed.slice(changed.indexOf('pub(crate) fn with_recording<R>'),changed.indexOf('pub(crate) struct Detached'));
  const id=block.slice(block.indexOf('pub(crate) fn recording_id44'));
  assert.match(block,/host\.note_gpu_work\(\);\s+host\.bump_indirect_epoch\(\);\s+let mut state/);
  assert.match(id,/checked_recording44\(this, \|_, host\| host\.id\(\)\)/);
  assert.match(id,/thin::for_external[\s\S]+LIST_FUNCTIONS[\s\S]+NEWER_LIST_FUNCTIONS[\s\S]+list\.host\.as_ref\(\)\?/);
  assert.doesNotMatch(id,/note_gpu_work|bump_indirect_epoch|state\.lock/);
  assert.throws(()=>list44(changed));
});
