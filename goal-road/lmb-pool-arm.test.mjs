import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {anchorEnv,profileEngine} from './pilot-quality.mjs';
import {assertSafeSubmission} from './water-run.mjs';
import {validate} from './water-pilot.mjs';
import {poolArm,validatePool,selectPool} from './lmb-pool-arm.mjs';

const baseline=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-29.json')));
const req={...baseline,balance:poolArm,placedPool:true};
const control={...anchorEnv({data:'d',trace:'t',frames:'f',cache:'c'},{},profileEngine),
 JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const env={...control};selectPool(env);
test('only the placed pool selection differs from the verified Quality control',()=>{
  const {JJAM_ALIAS_EXACT,...rest}=control;
  assert.equal(JJAM_ALIAS_EXACT,'probe');
  assert.deepEqual(env,{...rest,LARP_ALIAS_SHARE:'1',LARP_ALIAS_TILED:'0'});
  assert.equal(validatePool(baseline),false);
  assert.equal(validatePool(req),true);
  validate(poolArm,req);assertSafeSubmission(env,req);
  assertSafeSubmission(control,baseline);
});
test('no alternate shaders, changed seed, partial modes or leaked flags',()=>{
  for(const alter of [{placedPool:1},{placedPool:false},{balance:baseline.balance},{heatHaze:true},
        {qaDrive:true},{fullDigest:'bad'},{waveShadow:'bad'},{waterSlice:'bad'},{heapScatter:true},
        {fg:true},{rt:'off'},{memory:{...req.memory,LARP_ALIAS_SHARE:'1'}}]){
    assert.throws(()=>validate(poolArm,{...req,...alter}));
    assert.throws(()=>assertSafeSubmission(env,{...req,...alter}));
  }
  for(const alter of [{LARP_ALIAS_TILED:'1'},{LARP_ALIAS_SHARE:'0'},{JJAM_ALIAS_EXACT:'probe'},
    {LARP_TEXTURE_DETAIL:'half'},{LARP_ALIAS_OWN:''},{LARP_ALIAS_SHARE_MIN:'0'},{larp_alias_tiled:'0'}]){
    assert.throws(()=>assertSafeSubmission({...env,...alter},req));
  }
  assert.throws(()=>assertSafeSubmission(control,req));
  assert.throws(()=>assertSafeSubmission(env,baseline));
  assert.throws(()=>selectPool({...control,LARP_ALIAS_OWN:''}));
});
