import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {focusEngine,focusSource,focusPackage,focusRequest,focusEnv,focusModes,minuteSource} from './pilot-quality.mjs';
import {stage} from './water-stage.mjs';
import {hostMap,scope} from './lmb-focus.mjs';
import {validate,minuteClear} from './water-pilot.mjs';
import {playerHash} from './launch.mjs';
import {read,base} from './vram-package.mjs';
import {assertSafeSubmission} from './water-run.mjs';
import {compare} from './lmb-compare-logs.mjs';

test('wait out queued power-of-two screenshots before arming, including frame 4096',()=>{
 const marker=n=>'Jjamppong presentation route frame='+n+' swap_w=3840\n';
 assert(!minuteClear(''));
 for(const n of [3904,4026,4087,4095,4096,4127,8192])assert(!minuteClear(marker(3200)+marker(n)));
 for(const n of [3903,4128,4148,5000,8224])assert(minuteClear(marker(4087)+marker(n)));
});

test('LMB focus only changes host locks and texture barrier mapping',()=>{
 const f=stage(false,'focus-quality');
 assert.equal(f.origin,minuteSource);
 assert.equal(f.output,focusSource);
 assert.deepEqual(f.changed.map(c=>c.path).sort(),['barriers','renderopt'].map(n=>'crates/larp-gpu/src/'+n+'.rs'));
 for(const [fn,key] of [[hostMap,'renderopt'],[scope,'barriers']]){
   const after=read(join(base,'bench-lmb-focus/crates/larp-gpu/src',key+'.rs')).toString();
   assert.throws(()=>fn(after));
 }
});

test('exact policy, release, proof, FSR folder and whole submissions are inseparable',()=>{
 for (const map of focusModes) {
   const job={...focusRequest(map),balance:'lmb-pad-14',qaPad:true,playerHash,waterReport:true,
      parkedFixture:'v457',lmbReport:true,isolatedPad:true,verified:{engine:focusEngine,source:focusSource}};
   validate('lmb-pad-14',job);
   const e=focusEnv({data:'d',cache:'c',frames:'f',trace:'t'},{jjam_lmb_host_map:'x',LARP_VIEW_STRIPES:'0',LARP_SEND_AS_PREPARED:'1'},map);
   assert(!Object.hasOwn(e,'jjam_lmb_host_map'));
   assert.equal(e.LARP_FSR_PATH,join(focusPackage,'fsr'));
   assert.equal(e.JJAM_LMB_HOST_MAP,map);
   const ok={...e,JJAM_QA_MINUTE:'1',JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457'};
   if(map==='base')assertSafeSubmission(ok,job);
   else assert.throws(()=>assertSafeSubmission(ok,job),/retired after device loss/);
   for(const bad of [{JJAM_LMB_HOST_MAP:'other'},{LARP_VIEW_STRIPES:'0'},{LARP_SEND_AS_PREPARED:'1'},{LARP_FSR_PATH:'elsewhere'}])
      assert.throws(()=>assertSafeSubmission({...ok,...bad},job));
   for(const bad of [{hostMap:undefined},{hostMap:'x'},{verified:{engine:focusEngine,source:minuteSource}},{fg:true},{tracePreset:'card-lists'}])
      assert.throws(()=>validate('lmb-pad-14',{...job,...bad}));
 }
});
test('the original seven logs and the budget gap remain reproducible',()=>{
 const r=compare();
 assert.deepEqual(r,JSON.parse(read(join(base,'reports/vram/lmb-compare/pad-6-12.json'))));
 assert.deepEqual(r.summary.budgetExceeded,[6]);
 assert.deepEqual(r.summary.deviceRemoved,[12]);
 assert.equal(r.runs.at(-1).budget.ageAtLogEndMs,8662);
});
