import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base} from './vram-package.mjs';
import {hitInputs,hitPackage} from './lmb-hit-pack.mjs';
import {assertSafeSubmission} from './water-run.mjs';
import {playerHash} from './launch.mjs';
import {anchorEnv,anchorRequest,profileEngine,profileSource} from './pilot-quality.mjs';
test('26 retains both ray queries, binding layouts and companion files',()=>{
 const {folder,receipt}=hitPackage();
 assert.equal(receipt,'a1b59219f4ada89000e6d6f20e24b725d1c856323e0d9749ba68e912e5351b5e');
 assert.equal(folder,join(base,'variants','lmb-hit-26'));
 assert.deepEqual(hitInputs().map(r=>r.file),['002e93a6cc2aa355.compute.dxil','96ccb14ef981fd85.compute.dxil']);
});
test('26 never also selects the earlier GI trial',()=>{
 const {folder,receipt}=hitPackage();
 const job={...anchorRequest(profileEngine),balance:'lmb-pad-26',qaPad:true,isolatedPad:true,sharedHit:receipt,
   waterReport:true,parkedFixture:'v457',playerHash,lmbReport:true,verified:{engine:profileEngine,source:profileSource}};
 const baseEnv={...anchorEnv({data:'data',trace:'trace',cache:'cache',frames:'frames'},{},profileEngine),
   JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
 const env={...baseEnv,LARP_SHADER_REPLACE:folder};
 assertSafeSubmission(env,job);
 for(const bad of [baseEnv,{...env,LARP_SHADER_REPLACE:join(base,'variants/lmb-quad-25')},{...env,JJAM_LMB_ZERO_PRODUCT:'1'}])
   assert.throws(()=>assertSafeSubmission(bad,job));
 const {sharedHit,...other}=job;
 assert.throws(()=>assertSafeSubmission(env,other));
 for(const changes of [{sharedHit:'0'.repeat(64)},{balance:'lmb-pad-25'},{zeroProduct:receipt},{quadReuse:receipt},{rtPace:true}])
   assert.throws(()=>assertSafeSubmission(env,{...job,...changes}));
});
