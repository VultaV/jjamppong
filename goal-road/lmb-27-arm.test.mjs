import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {playerHash} from './launch.mjs';
import {anchorEnv,anchorRequest,profileEngine,profileSource,exactEngine} from './pilot-quality.mjs';
import {assertSafeSubmission} from './water-run.mjs';
import {validate} from './water-pilot.mjs';
import {arm27,spec27,requireApproval27} from './lmb-27-arm.mjs';

const job={...anchorRequest(profileEngine),balance:arm27,qaPad:true,qaDrive:false,playerHash,
 isolatedPad:true,waterReport:true,parkedFixture:'v457',lmbReport:true,shaderProfile:spec27,
 verified:{engine:profileEngine,source:profileSource}};
const baseline={...anchorEnv({data:'data',cache:'cache',trace:'trace',frames:'frames'},
 {LARP_SHADER_PROFILES:'*=standard',larp_shader_profiles:'@file'},profileEngine),
 JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const env={...baseline,LARP_SHADER_PROFILES:spec27};

test('27 retains cone and the pinned minute path and fails closed while approval is missing',()=>{
 assert.equal(arm27,'lmb-pad-27');
 assert.equal(spec27,'39f0e9aeb156a61c=balanced_sink_remat');
 assert.equal(env.LARP_SHADER_REPLACE,join(base,'variants','cone'));
 assert(!Object.keys(baseline).some(k=>/^LARP_SHADER_PROFILES$/i.test(k)));
 validate(arm27,job);
 const file=join(base,'reports/vram/lmb-profile/ir.json');
 if(existsSync(file)&&JSON.parse(read(file)).approve27===true){
   requireApproval27();
   assertSafeSubmission(env,job);
 }else{
   const err=/ir\.json|needs verified IR/;
   assert.throws(requireApproval27,err);
   assert.throws(()=>assertSafeSubmission(env,job),err);
 }
});

test('27 rejects route changes, mixed profiles and overlapping replacement trials',()=>{
 const {shaderProfile,...plain}=job;
 const other={...plain,balance:'lmb-pad-21'};
 validate(other.balance,other);
 assertSafeSubmission(baseline,other);
 assert.throws(()=>assertSafeSubmission(env,other));
 const wrong=['*=balanced_sink_remat',spec27+',*=standard','@file','39f0e9aeb156a61c=balanced_remat'];
 for(const bad of [plain,...wrong.map(v=>({...job,shaderProfile:v})),
   {...job,sha256:exactEngine},{...job,verified:{engine:profileEngine,source:'unknown'}},
   {...job,qaDrive:true},{...job,sharedHit:'x'},{...job,quadReuse:'x'},{...job,zeroProduct:'x'},
   {...job,balance:other.balance}]){
   assert.throws(()=>validate(bad.balance,bad));
   assert.throws(()=>assertSafeSubmission(env,bad));
 }
 for(const bad of [baseline,{...env,larp_shader_profiles:spec27},{...env,LARP_SHADER_REPLACE:'other'},
     ...wrong.map(v=>({...env,LARP_SHADER_PROFILES:v}))])
   assert.throws(()=>assertSafeSubmission(bad,job),e=>!/ir\.json|needs verified IR/.test(e.message));
});
