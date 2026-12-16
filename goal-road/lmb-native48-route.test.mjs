// Offline only. Reconstruct the input from archived receipts without preparing a trial.
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {anchorEnv,anchorRequest,byEngine,byMode,isMinute,isQuality,isNativeMinute,isNativeMode,
 timedGroups,assertObserverRoute,validateNative48,nativeEngine,nativeProfileEngine,scratchEngine,
 native48Arm as id,native48Engine as exe,native48Source as source,native48Package} from './pilot-quality.mjs';
import {launchMode} from './water-auto.mjs';
import {minuteMode} from './pilot-check.mjs';
import {assertReleaseAllowed,assertSafeSubmission} from './water-run.mjs';
import {validate} from './water-pilot.mjs';

const mode='native48',paths={data:'d',cache:'c',frames:'f',trace:'t'};
const prior=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-19.json')));
const timed=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-32.json')));
const refit={JJAM_RT_REFIT_READY:'1',JJAM_RT_REFIT_SCRATCH:'1'};
const qa={JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457',JJAM_QA_MINUTE:'1',JJAM_LMB_REPORT:'1'};
const env={...anchorEnv(paths,{},exe,id),...qa};
const files=JSON.parse(read(join(base,'play-lmb-native-profile/files.json')));
const manifest=sha(JSON.stringify({...files,'Jjamppong.exe':exe},null,2)+'\n');
const request={...prior,balance:id,sha256:exe,memory:{...prior.memory,...refit},
 verified:{...prior.verified,source,engine:exe,manifest}};

test('native48 accepts the pitched native CLI only with its own slot and executable',()=>{
 assert.equal(id,'lmb-pad-48');
 assert.equal(byMode(mode),byEngine(exe));
 assert.deepEqual(byEngine(exe),{mode,engine:exe,source,stage:mode,runtime:native48Package});
 assert.equal(native48Package,join(base,'play-lmb-native48'));
 assert(isMinute(exe)&&isNativeMode(mode)&&isNativeMinute(exe)&&!isQuality(exe)&&!timedGroups(mode));
 assertObserverRoute(id,mode);
 assertReleaseAllowed('play',exe,mode);
 for(const name of [mode,mode+'-prepared']){
   assert.equal(minuteMode(name,true,false),mode);
   assert.throws(()=>minuteMode(name,false,false));
   assert.throws(()=>minuteMode(name,true,true));
 }
 for(const name of ['quality-native48','native-48','native48-prepare','native48-prepared-extra'])
   assert.throws(()=>minuteMode(name,true,false));
 assert.equal(launchMode(true,false,false,false,false,mode),'native48-play');
 for(const flags of [[false,false,false,false,false],[true,true,false,false,false],[true,false,true,false,false],
   [true,false,false,'plan',false],[true,false,false,false,true]])assert.throws(()=>launchMode(...flags,mode));
 for(const other of ['native','native-profile','refit46','profile',false]){
   assert.throws(()=>assertObserverRoute(id,other));
   assert.throws(()=>assertReleaseAllowed('play',exe,other));
 }
 for(const other of [nativeEngine,nativeProfileEngine,scratchEngine]){
   assert.throws(()=>assertReleaseAllowed('play',other,mode));
   assert.throws(()=>anchorRequest(other,id));
 }
 for(const other of ['lmb-pad-19','lmb-pad-32','lmb-pad-47','lmb-pad-49']){
   assert.throws(()=>assertObserverRoute(other,mode));
   assert.throws(()=>anchorEnv(paths,{},exe,other));
 }
});

test('native48 preserves the native 19 inputs, native 32 INI and only adds the two RT switches',()=>{
 assert.equal(request.nativeIniSha256,timed.nativeIniSha256);
 assert.equal(request.fullDigest,timed.fullDigest);
 assert.equal(request.requiredPages,32768);
 assert.equal(request.memory.LARP_CARD_TIMES,'0');
 assert.deepEqual(anchorRequest(exe,id),{...anchorRequest(nativeEngine),sha256:exe,memory:request.memory});
 assert.deepEqual(env,{...anchorEnv(paths,{},nativeEngine),...refit,...qa});
 assert(!Object.keys(env).some(k=>/^(JJAM_GPU_SUMS|LARP_GPU_TIMING|LARP_HITCH_MS|LARP_FSR_PATH|LARP_UPSCALER_SCALE)$/i.test(k)));
 assert(validateNative48(request));
 validate(id,request);
 assertSafeSubmission(env,request);
 assert.throws(()=>assertSafeSubmission(env,anchorRequest(exe,id)));
 const inherited={LARP_CARD_TIMES:'1',jjam_gpu_sums:'1',LARP_GPU_TIMING:'0',larp_hitch_ms:'0',LARP_FSR_PATH:'x',
    JJAM_RT_REFIT_READY:'0',JJAM_RT_REFIT_SCRATCH:'0',LARP_UPSCALER:'fsr'};
 assert.deepEqual({...anchorEnv(paths,inherited,exe,id),...qa},env);
});

test('native48 refuses changed input, missing safeguards, FSR, FG or profiling across both validation paths',()=>{
 for(const change of [{balance:prior.balance},{sha256:nativeEngine},{guardProfile:false},{requiredPages:16384},
   {scale:2/3},{fg:true},{rt:'off'},{cap:60},{cardTimes:true},{tracePreset:'gpu-groups'},{fsrTimes:false},
   {nativeIniSha256:'0'.repeat(64)},{verified:prior.verified},{memory:prior.memory},{fullDigest:'x'}]){
   const req={...request,...change};
   assert.throws(()=>validate(req.balance,req));
   assert.throws(()=>assertSafeSubmission(env,req));
 }
 for(const key of [...Object.keys(qa),...Object.keys(refit),'LARP_CARD_TIMES','LARP_FRAMETIMES']){
   const altered={...env};delete altered[key];
   assert.throws(()=>assertSafeSubmission(altered,request));
   assert.throws(()=>assertSafeSubmission({...env,[key.toLowerCase()]:env[key]},request));
 }
 for(const change of [{LARP_CARD_TIMES:'1'},{JJAM_GPU_SUMS:'0'},{LARP_GPU_TIMING:'0'},{LARP_HITCH_MS:'0'},
   {LARP_FRAME_RATE:'60'},{LARP_UPSCALER:'fsr'},{LARP_FSR_PATH:'x'},{LARP_RT:'off'},{LARP_FRAME_GENERATION:'on'},
   {JJAM_RT_REFIT_READY:'0'},{JJAM_RT_REFIT_SCRATCH:'0'},{LARP_INPUT_SCRIPT:'x'}])
   assert.throws(()=>assertSafeSubmission({...env,...change},request));
});
