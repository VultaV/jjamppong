// Dry-run checks. No host process, save preparation or stage write.
import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {anchorEnv,anchorRequest,byEngine,byMode,isMinute,isNativeMinute,isQuality,timedGroups,
  nativeEngine,profileEngine,exactEngine,nativeProfileEngine as exe,nativeProfilePackage,nativeProfileSource as source}
  from './pilot-quality.mjs';
import {launchMode} from './water-auto.mjs';
import {minuteMode} from './pilot-check.mjs';
import {validate} from './water-pilot.mjs';
import {assertReleaseAllowed,assertSafeSubmission} from './water-run.mjs';

const mode='native-profile',id='lmb-pad-30',paths={data:'d',cache:'c',frames:'f',trace:'t'};
const timing={LARP_CARD_TIMES:'1',JJAM_GPU_SUMS:'1'};
const qa={JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PAD:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const reference=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-19.json')));
const request={...reference,sha256:exe,balance:id,verified:{engine:exe,source},
  cardTimes:true,tracePreset:'gpu-groups',memory:{...reference.memory,...timing}};
const env={...anchorEnv(paths,{},exe),...qa};

test('native profile maps to the isolated timed 30 FPS binary for both launch paths',()=>{
 assert(isMinute(exe)&&isNativeMinute(exe)&&!isQuality(exe)&&timedGroups(mode));
 assert.equal(byMode(mode),byEngine(exe));
 assert.equal(byMode(mode).stage,mode);
 assert.equal(byMode(mode).runtime,nativeProfilePackage);
 assert.equal(nativeProfilePackage,join(base,'play-lmb-native-profile'));
 assert.equal(source,'cba83cdf48d7f4851d0041f07ac06543a36265e6d6afd0d73232acfe2d90a28b');
 const pins=read(join(import.meta.dirname,'qs-memory.ps1')).toString().split(/\r?\n/).filter(s=>s.includes("'play-lmb-native-profile'"));
 assert.deepEqual(pins.map(s=>s.trim()),["'play-lmb-native-profile'='"+exe+"'"]);
 for(const name of [mode,mode+'-prepared']){
   assert.equal(minuteMode(name,true,false),mode);
   assert.throws(()=>minuteMode(name,false,false));
   assert.throws(()=>minuteMode(name,true,true));
 }
 assert.equal(launchMode(true,false,false,false,false,mode),'native-profile-play');
 for(const flags of [[false,false,false,false,false],[true,true,false,false,false],
     [true,false,true,false,false],[true,false,false,'plan',false],[true,false,false,false,true]])
   assert.throws(()=>launchMode(...flags,mode));
 for(const name of ['quality-native-profile','native-profile-prepare','native-profile-prepared-extra'])
   assert.throws(()=>minuteMode(name,true,false));
 assertReleaseAllowed('play',exe,mode);
 for(const other of ['native','profile','exact'])assert.throws(()=>assertReleaseAllowed('play',exe,other));
 for(const other of [nativeEngine,profileEngine,exactEngine])assert.throws(()=>assertReleaseAllowed('play',other,mode));
});

test('the native guard, 4K, RT and save choices match the 19th trial, adding only time groups',()=>{
 const control=anchorRequest(nativeEngine);
 assert.deepEqual(anchorRequest(exe),{...control,sha256:exe,cardTimes:true,
   tracePreset:'gpu-groups',memory:{...control.memory,...timing}});
 assert.deepEqual(env,{...anchorEnv(paths,{},nativeEngine),...qa,...timing});
 const poison={LARP_HEAP_SCATTER:'1',larp_shader_profiles:'*=standard',larp_fsr_path:'x',LARP_UPSCALER_SCALE:'1',
   JJAM_LMB_ZERO_PRODUCT:'1',JJAM_QA_DRIVE:'1',JJAM_RT_ANCHOR:'observe',JJAM_GPU_SUMS:'0',LARP_GPU_TIMING:'1'};
 assert.deepEqual({...anchorEnv(paths,poison,exe),...qa},env);
 validate(id,request);
 assertSafeSubmission(env,request);
 assertSafeSubmission(env,anchorRequest(exe));
 assert.throws(()=>assertSafeSubmission(env,control));
 assert.throws(()=>assertSafeSubmission({...anchorEnv(paths,{},nativeEngine),...qa},request));
});

test('native timing rejects upscaling, alternate guards and mixed or missing time switches',()=>{
 for(const change of [{requiredPages:undefined},{requiredPages:16384},{requiredExtent:'2560x1440'},{mode:'quality'},
   {guardProfile:false},{cap:60},{scale:2/3},{fg:true},{rt:'off'},{fsrTimes:true},{cardTimes:false},
   {tracePreset:'card-lists'},{verified:{engine:exe,source:'wrong'}},{qaDrive:true},{parkedFixture:'v456'},
   {heapScatter:true},{shaderProfile:'*=standard'},{memory:reference.memory}]){
   assert.throws(()=>assertSafeSubmission(env,{...request,...change}));
   assert.throws(()=>validate(id,{...request,...change}));
 }
 for(const key of [...Object.keys(qa),...Object.keys(timing),'LARP_CARD_HEAP_MB','LARP_ULTRAWIDE','LARP_RT']){
   const partial={...env};delete partial[key];
   assert.throws(()=>assertSafeSubmission(partial,request));
   assert.throws(()=>assertSafeSubmission({...env,[key.toLowerCase()]:env[key]},request));
 }
 for(const change of [{LARP_FSR_PATH:'x'},{LARP_UPSCALER:'fsr'},{LARP_UPSCALER_SCALE:'0.6666666666666666'},
   {LARP_ULTRAWIDE:'0'},{LARP_FRAME_RATE:'60'},{LARP_CARD_TIMES:'0'},{JJAM_GPU_SUMS:'0'},
   {LARP_GPU_TIMING:'0'},{LARP_SEND_AS_PREPARED:'live'},{JJAM_LMB_ZERO_PRODUCT:'1'}])
   assert.throws(()=>assertSafeSubmission({...env,...change},request));
});
