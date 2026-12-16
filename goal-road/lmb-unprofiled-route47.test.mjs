import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {validate} from './water-pilot.mjs';
import {assertSafeSubmission,assertReleaseAllowed} from './water-run.mjs';
import {minuteMode} from './pilot-check.mjs';
import {launchMode} from './water-auto.mjs';
import {
 anchorRequest,anchorEnv,assertObserverRoute,validateRefit,isUnprofiled,
 scratchArm,scratchEngine,unprofiledArm,refitEngine
} from './pilot-quality.mjs';

// Only read the completed control. Never stage data or start the pilot.
const prior=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-46.json')));
const paths={data:'data',cache:'cache',trace:'trace',frames:'frames'};
const qa={JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const original={...anchorEnv(paths,{},scratchEngine),...qa};
const env={...anchorEnv(paths,{},scratchEngine,unprofiledArm),...qa};
const req=structuredClone(prior);
req.balance=unprofiledArm;
req.cardTimes=req.fsrTimes=false;
req.memory.LARP_CARD_TIMES='0';
delete req.memory.JJAM_GPU_SUMS;
delete req.tracePreset;

test('47 reuses the 46 package, preserves the minute and only removes GPU profiling',()=>{
 assert.equal(unprofiledArm,'lmb-pad-47');
 assert(isUnprofiled(req.balance,scratchEngine));
 assert(!isUnprofiled(scratchArm,scratchEngine));
 const mode=minuteMode('quality-refit46-prepared',true,false);
 assert.equal(mode,'refit46');
 assert.equal(launchMode(true,true,false,false,false,mode),'refit46-play');
 assert.throws(()=>minuteMode('quality-refit46-prepared',false,false));
 assertObserverRoute(unprofiledArm,mode);
 assertReleaseAllowed('play',scratchEngine,mode);
 const {JJAM_GPU_SUMS,...expected}=original;
 assert.equal(JJAM_GPU_SUMS,'1');
 assert.deepEqual(env,{...expected,LARP_CARD_TIMES:'0'});
 assert.equal(env.JJAM_WATER_REPORT,'1');
 assert.equal(env.LARP_FRAMETIMES,paths.trace);
 assert(!('LARP_GPU_TIMING' in env||'LARP_HITCH_MS' in env));
 for(const [key,value] of Object.entries(anchorRequest(scratchEngine,unprofiledArm)))
   if(!['balance','qaPad'].includes(key))assert.deepEqual(value,req[key],key);
 for(const [input,environment] of [[prior,original],[req,env]]){
   assert(validateRefit(input));
   validate(input.balance,input);
   assertSafeSubmission(environment,input);
 }
});

test('reject crossed trial IDs, alternate engines and settings, including telemetry changes',()=>{
 assert.throws(()=>anchorRequest(refitEngine,unprofiledArm));
 assert.throws(()=>anchorEnv(paths,{},refitEngine,unprofiledArm));
 for(const mode of ['triple','refit45','profile',false])assert.throws(()=>assertObserverRoute(unprofiledArm,mode));
 assert.throws(()=>assertObserverRoute('lmb-pad-48','refit46'));
 assert.throws(()=>assertSafeSubmission(env,prior));
 assert.throws(()=>assertSafeSubmission(original,req));
 for(const patch of [{balance:scratchArm},{sha256:refitEngine},{cardTimes:true},{fsrTimes:true},
   {tracePreset:'gpu-groups'},{fg:true},{rt:'off'},{output:[2560,1440]},{fullDigest:'0'.repeat(64)},
   {waterReport:false},{memory:{...req.memory,JJAM_GPU_SUMS:'0'}},{memory:{...req.memory,LARP_CARD_TIMES:'1'}}]){
   const changed={...req,...patch};
   assert.throws(()=>validate(changed.balance,changed));
   assert.throws(()=>assertSafeSubmission(env,changed));
 }
 assert.throws(()=>validateRefit({...prior,balance:unprofiledArm}));
});

test('47 rejects injected switches and retains exact controlled environment validation',()=>{
 const inherited={LARP_CARD_TIMES:'1',jjam_gpu_sums:'1',LARP_GPU_TIMING:'0',larp_hitch_ms:'0'};
 assert.deepEqual({...anchorEnv(paths,inherited,scratchEngine,unprofiledArm),...qa},env);
 for(const patch of [{LARP_CARD_TIMES:'1'},{larp_card_times:'0'},{JJAM_GPU_SUMS:'0'},{jjam_gpu_sums:'1'},
   {LARP_GPU_TIMING:'0'},{LARP_HITCH_MS:'0'},{JJAM_RT_REFIT_READY:'0'},{JJAM_RT_REFIT_SCRATCH:'0'},
   {LARP_RT:'off'},{LARP_FRAME_GENERATION:'on'},{JJAM_WATER_REPORT:'0'},{JJAM_QA_MINUTE:'0'},
   {LARP_INPUT_SCRIPT:'x'},{LARP_NO_MODS:'0'},{LARP_CAPTURE_WORLD:'1'}]){
   assert.throws(()=>assertSafeSubmission({...env,...patch},req));
 }
});
