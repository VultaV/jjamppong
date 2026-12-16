import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {lmb053Submit} from './lmb-053-submit.mjs';

const text = p=>readFileSync(new URL(p,import.meta.url),'utf8');
const base = text('../bench-lmb-triple/crates/larp-hle/src/modules/dstorage.rs');
const proof = JSON.parse(text('../reports/vram/lmb-compare/dstorage-053.json'));
const changed = lmb053Submit(base);
test('trial 42 source is pinned, no double application',()=>{
  assert.throws(()=>lmb053Submit(base+'\n'),/original trial-42/);
  assert.throws(()=>lmb053Submit(changed),/original trial-42/);
  assert.equal(createHash('sha256').update(changed).digest('hex').toUpperCase(),proof.diff[0].after);
});
test('public submit releases lock before optional wake and retains forced full-queue path',()=>{
  const submit = changed.slice(changed.indexOf('extern "system" fn submit('),changed.indexOf('/// Ends the queue whatever'));
  assert.match(submit,/let wake = jjam_submit_batch\(&mut lanes, id, skip\);\s*drop\(lanes\);\s*if wake \{\s*scheduler\.work\.notify_all\(\);/);
  const before = 'extern "system" fn submit(';
  assert.equal(changed.slice(0,changed.indexOf('// Keep flush, status')),base.slice(0,base.indexOf(before)));
  const suffix='/// Ends the queue whatever';
  const tests='    #[test]\n    fn jjam053_opt_in_only()';
  const after='    #[test]\n    fn submit_reuses_the_lane_allocation';
  assert.equal(changed.slice(changed.indexOf(suffix),changed.indexOf(tests)),base.slice(base.indexOf(suffix),base.indexOf(after)));
  assert.equal(changed.slice(changed.indexOf(after)),base.slice(base.indexOf(after)));
});
