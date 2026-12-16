// Read-only route checks using the signed-off 46 input. No pilot or staging.
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {anchorEnv,anchorRequest,assertObserverRoute,validateRefit,heapGapArm as id,
 scratchArm,scratchEngine as exe,unprofiledArm,refitEngine,native48Engine} from './pilot-quality.mjs';
import {reflectionRequest} from './lmb-reflection43.mjs';
import {launchMode} from './water-auto.mjs';
import {minuteMode} from './pilot-check.mjs';
import {validate} from './water-pilot.mjs';
import {assertSafeSubmission,assertReleaseAllowed} from './water-run.mjs';

const control=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-46.json')));
const paths={data:'d',cache:'c',frames:'f',trace:'t'};
const qa={JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PAD:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const prior={...anchorEnv(paths,{},exe,scratchArm),...qa};
const env={...anchorEnv(paths,{},exe,id),...qa};
const req={...control,balance:id,memory:{...control.memory,LARP_HEAP_GAP:'4096'}};

test('trial 49 reuses the 46 FSR Quality, High reflections, RT and GPU timestamps with only a 4 KiB gap',()=>{
 assert.equal(id,'lmb-pad-49');
 const mode=minuteMode('quality-refit46-prepared',true,false);
 assert.equal(mode,'refit46');
 assert.equal(launchMode(true,true,false,false,false,mode),'refit46-play');
 assertObserverRoute(id,mode);
 assertReleaseAllowed('check',exe,mode,id);
 assert.equal(req.sha256,exe);
 assert.deepEqual(env,{...prior,LARP_HEAP_GAP:'4096'});
 assert.equal(env.LARP_CARD_TIMES,'1');
 assert.equal(env.JJAM_GPU_SUMS,'1');
 assert.equal(env.LARP_UPSCALER,'fsr');
 assert.equal(env.LARP_RESOLUTION,'3840x2160');
 assert.equal(env.LARP_FRAME_GENERATION,'off');
 assert.equal(env.LARP_RT,'hardware');
 assert(!('LARP_GPU_TIMING' in env||'LARP_HITCH_MS' in env));
 assert.deepEqual({...control,...anchorRequest(exe,id),...reflectionRequest,balance:id,qaPad:true},req);
 assert.deepEqual({...anchorEnv(paths,{LARP_HEAP_GAP:'128',larp_heap_gap:'8192',LARP_CARD_TIMES:'0',
     LARP_HEAP_COALESCE:'off',JJAM_GPU_SUMS:'0'},exe,id),...qa},env);
 for(const [entry,environment] of [[req,env],[control,prior]]){
   assert(validateRefit(entry));
   validate(entry.balance,entry);
   assertSafeSubmission(environment,entry);
 }
});

test('DEVICE_REMOVED retires only trial 49 for play while keeping its evidence checkable',()=>{
 assert.throws(()=>assertReleaseAllowed('play',exe,'refit46',id),/49 retired after DEVICE_REMOVED/);
 assertReleaseAllowed('check',exe,'refit46',id);
 for(const arm of [scratchArm,unprofiledArm])assertReleaseAllowed('play',exe,'refit46',arm);
 assertReleaseAllowed('play',native48Engine,'native48','lmb-pad-48');
});

test('49 refuses another recipe, executable, slot, instrument setting or reflection input',()=>{
 for(const mode of [false,'native48','triple','refit45','profile'])assert.throws(()=>assertObserverRoute(id,mode));
 assert.throws(()=>assertObserverRoute('lmb-pad-50','refit46'));
 for(const other of [refitEngine,native48Engine]){
   assert.throws(()=>anchorEnv(paths,{},other,id));
   assert.throws(()=>anchorRequest(other,id));
 }
 for(const patch of [{balance:scratchArm},{balance:unprofiledArm},{sha256:refitEngine},{cardTimes:false},
   {fsrTimes:false},{tracePreset:undefined},{fg:true},{scale:null},{requiredExtent:'3840x2160'},{cap:30},
   {reflectionIni:'x'},{inputSha256:'x'},{fullDigest:'x'},{memory:control.memory},
   ...[{LARP_HEAP_GAP:'2048'},{LARP_HEAP_GAP:4096},{larp_heap_gap:'4096'},{JJAM_GPU_SUMS:'0'},
       {LARP_CARD_TIMES:'0'},{JJAM_RT_REFIT_SCRATCH:'0'}].map(m=>({memory:{...req.memory,...m}}))]){
   const changed={...req,...patch};
   assert.throws(()=>validate(changed.balance,changed));
   assert.throws(()=>assertSafeSubmission(env,changed));
 }
});

test('49 rejects heap-gap leakage and extra or mismatched live switches',()=>{
 assert.throws(()=>assertSafeSubmission(prior,req));
 assert.throws(()=>assertSafeSubmission(env,control));
 for(const patch of [{LARP_HEAP_GAP:'2048'},{larp_heap_gap:'4096'},{LARP_HEAP_COALESCE:'0'},
   {LARP_CARD_TIMES:'0'},{JJAM_GPU_SUMS:'0'},{LARP_GPU_TIMING:'0'},{JJAM_RT_REFIT_READY:'0'},
   {LARP_FRAME_GENERATION:'on'},{LARP_FRAME_RATE:'30'},{JJAM_QA_MINUTE:'0'}])
   assert.throws(()=>assertSafeSubmission({...env,...patch},req));
});
