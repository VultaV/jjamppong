// Single-variable A/B. Opt into the renderer's standard placed alias heaps,
// only in this cloned Quality session. Never force texture drops or tile mode.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
export const poolArm='lmb-pad-34';
export function rejectFailedPool(id){
 assert.notEqual(id,poolArm,'retired after 305 consecutive >100 ms frames in trial 34');
}
export function validatePool(req){
  if(req.balance!==poolArm){
    assert(!('placedPool' in req),'pool trial only');
    return false;
  }
  const baseline=read(join(base,'reports/vram/lmb-pilot/input-pad-29.json'));
  assert.equal(sha(baseline),'84c3f55bb6148b2c8ef354a4aba572b0a0d8503491b7134078662b7dd2d0ae89');
  assert.deepEqual(req,{...JSON.parse(baseline),balance:poolArm,placedPool:true});
  return true;
}
export function selectPool(env){
  assert.deepEqual(Object.keys(env).filter(k=>/^(LARP_ALIAS_|JJAM_ALIAS_EXACT)/i.test(k)),['JJAM_ALIAS_EXACT']);
  assert.equal(env.JJAM_ALIAS_EXACT,'probe');
  assert.equal(env.LARP_TEXTURE_DETAIL,'full');
  delete env.JJAM_ALIAS_EXACT;
  env.LARP_ALIAS_SHARE='1';
  env.LARP_ALIAS_TILED='0';
}
