// Exercise selection and guard functions only. No preparation, scan, launch or writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {qobserveArm,qobserveEngine,qobservePackage,qobserveSource,profileEngine,profilePackage,c56Arm,c56Engine,
  byMode,byEngine,timedGroups,isQuality,isNativeMinute,assertObserverRoute,validateQobserve,
  anchorRequest,anchorEnv} from './pilot-quality.mjs';
import {minuteMode} from './pilot-check.mjs';
import {launchMode} from './water-auto.mjs';
import {assertReleaseAllowed,assertSafeSubmission} from './water-run.mjs';
import {target,validate} from './water-pilot.mjs';

const mode='qobserve';
const load=n=>JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-'+n+'.json')));
const paths={data:'d',trace:'t',cache:'c',frames:'f'};

test('qobserve is isolated to 39, Quality with full pitch and no pause',()=>{
 assert.equal(qobserveArm,'lmb-pad-39');
 assert.equal(qobservePackage,join(base,'play-lmb-qobserve'));
 assert.deepEqual(byMode(mode),{mode,source:qobserveSource,engine:qobserveEngine,runtime:qobservePackage,stage:mode});
 assert.equal(target(qobserveArm).runtime,join('D:\\','Jjamppong-QA','play-lmb'));
 assert(timedGroups(mode));
 for(const prep of ['','-prepared']){
   assert.equal(minuteMode('quality-qobserve'+prep,true,false),mode);
   assert.throws(()=>minuteMode('quality-qobserve'+prep,false,false));
   assert.throws(()=>minuteMode('quality-qobserve'+prep,true,true));
   assert.throws(()=>minuteMode('native-qobserve'+prep,true,false));
 }
 assert.equal(launchMode(true,true,false,false,false,mode),'qobserve-play');
 for(const args of [[true,false,false,false,false],[false,true,false,false,false],
    [true,true,true,false,false],[true,true,false,true,false],[true,true,false,false,true]])
   assert.throws(()=>launchMode(...args,mode));
 assertObserverRoute('lmb-pad-29','profile');
 assertObserverRoute(c56Arm,'c56obs');
 for(const wrong of [c56Arm,'lmb-pad-29','lmb-pad-38','lmb-pad-40','pad-39'])
   assert.throws(()=>assertObserverRoute(wrong,mode));
 for(const wrong of ['profile','c56obs','exact','native-profile',undefined,false])
   assert.throws(()=>assertObserverRoute(qobserveArm,wrong));
 assert.throws(()=>assertReleaseAllowed('play',profileEngine,mode));
 assert.throws(()=>assertReleaseAllowed('play',qobserveEngine,'profile'));
});

test('only the executable and its source and manifest may differ from 29',()=>{
 const control=load(29);
 assert.equal(validateQobserve(control),false);
 assert.equal(validateQobserve(load(36)),false);
 assert.throws(()=>validateQobserve({...control,balance:qobserveArm}));
 if(!byEngine(qobserveEngine)){
   // Before release the placeholders must not authorize play or input.
   assert(!/^[0-9A-F]{64}$/.test(qobserveEngine)||!/^[0-9a-f]{64}$/.test(qobserveSource));
   assert.throws(()=>assertObserverRoute(qobserveArm,mode));
   assert.throws(()=>anchorRequest(qobserveEngine));
   assert.throws(()=>assertReleaseAllowed('play',qobserveEngine,mode));
   return;
 }
 assertObserverRoute(qobserveArm,mode);
 assert.throws(()=>assertReleaseAllowed('play',qobserveEngine,mode),/trial 39 stopped on a relay timeout/);
 assertReleaseAllowed('verify',qobserveEngine,mode);
 assert.equal(byEngine(qobserveEngine),byMode(mode));
 assert(isQuality(qobserveEngine)&&!isNativeMinute(qobserveEngine));
 const files=JSON.parse(read(join(profilePackage,'files.json')));
 const manifest=sha(JSON.stringify({...files,'Jjamppong.exe':qobserveEngine},null,2)+'\n');
 const verified={...control.verified,engine:qobserveEngine,source:qobserveSource,manifest};
 const req={...control,balance:qobserveArm,sha256:qobserveEngine,verified};
 const raw=anchorRequest(qobserveEngine);
 assert.deepEqual(raw,{...anchorRequest(profileEngine),sha256:qobserveEngine});
 const env=anchorEnv(paths,{},qobserveEngine);
 assert.deepEqual(env,{...anchorEnv(paths,{},profileEngine),LARP_FSR_PATH:join(qobservePackage,'fsr')});
 const qa={...env,JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
 assert.equal(validateQobserve(req),true);
 assertSafeSubmission(qa,req);
 validate(qobserveArm,req);
 for(const patch of [{balance:'lmb-pad-29'},{balance:c56Arm},{sha256:c56Engine},{sha256:profileEngine},
    {fg:true},{rt:'off'},{memory:{}},{scale:1},{cap:30},{cardTimes:false},{fsrTimes:false},{verified:control.verified},
    {verified:{...verified,source:control.verified.source}},{verified:{...verified,manifest:control.verified.manifest}},
    {inputSha256:'invalid'},{qaPad:false},{maskCut:true},{materialFlags:true},{placedPool:true}]){
   const changed={...req,...patch};
   assert.throws(()=>validateQobserve(changed));
   assert.throws(()=>assertSafeSubmission(qa,changed));
   assert.throws(()=>validate(qobserveArm,changed));
 }
 for(const patch of [{LARP_FSR_PATH:join(profilePackage,'fsr')},{LARP_SHADER_REPLACE:'other'},
    {LARP_FRAME_GENERATION:'on'},{JJAM_GPU_SUMS:'0'},{LARP_CARD_TIMES:'0'},{LARP_ONE_QUEUE:'0'}])
   assert.throws(()=>assertSafeSubmission({...qa,...patch},req));
});
