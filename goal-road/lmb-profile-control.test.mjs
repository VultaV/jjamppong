import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base} from './vram-package.mjs';
import {playerHash} from './launch.mjs';
import {anchorEngine,anchorEnv,anchorRequest,byEngine,byMode,isMinute,isQuality,
  profileEngine,profilePackage,profileSource,retainEngine} from './pilot-quality.mjs';
import {assertReleaseAllowed,assertSafeSubmission} from './water-run.mjs';
import {validate} from './water-pilot.mjs';
import {launchMode} from './water-auto.mjs';
import {minuteMode} from './pilot-check.mjs';

const paths={data:'d',cache:'c',trace:'t',frames:'f'};
const qa={JJAM_QA_PAD:'1',JJAM_QA_MINUTE:'1',JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const dirty={jjam_gpu_sums:'0',LARP_GPU_TIMING:'0',larp_card_times:'0',LARP_THIN_TRACE_MS:'5',
  JJAM_LMB_RETAIN:'1',JJAM_LMB_SNAPSHOT:'1',LARP_CAPTURE_WORLD:'1',LARP_SEND_AS_PREPARED:'live',
  JJAM_QA_DRIVE:'1',JJAM_QA_LOCAL:'0',VICTORY_TRIAL:'1'};
const group={JJAM_GPU_SUMS:'1',LARP_CARD_TIMES:'1'};
const pinned=!!byEngine(profileEngine);

test('GPU groups use the isolated FSR minute path and keep trial 20 blocked',()=>{
  assert.equal(minuteMode('quality-profile-prepared',true,false),'profile');
  assert.equal(launchMode(true,true,false,false,false,'profile'),'profile-play');
  for(const args of [[false,false],[true,true]])assert.throws(()=>minuteMode('quality-profile-prepared',...args));
  for(const args of [[false,true,false,false,false],[true,false,false,false,false],[true,true,true,false,false],
    [true,true,false,true,false],[true,true,false,'plan',false],[true,true,false,false,true]])
    assert.throws(()=>launchMode(...args,'profile'));
  assert.equal(byMode('profile').stage,'timed-graphics');
  assert.equal(profilePackage,join(base,'play-lmb-profile'));
  assert.throws(()=>assertReleaseAllowed('play',retainEngine,'retain'),/relay timeout/);
  assert.throws(()=>assertReleaseAllowed('play',anchorEngine,'profile'));
  if(!pinned){
    assert(profileEngine==='PENDING_PROFILE'||profileSource==='PENDING_SOURCE');
    assert.throws(()=>assertReleaseAllowed('play',profileEngine,'profile'));
    assert.throws(()=>anchorRequest(profileEngine));
    assert.throws(()=>anchorEnv(paths,dirty,profileEngine));
  }else{
    assert.equal(byEngine(profileEngine),byMode('profile'));
    assert(isQuality(profileEngine)&&isMinute(profileEngine));
    assertReleaseAllowed('play',profileEngine,'profile');
    assert.throws(()=>assertReleaseAllowed('play',profileEngine,'anchor'));
  }
});

test('ordinary anchor trials cannot inherit GPU groups or list timing',()=>{
  const env={...anchorEnv(paths,dirty),...qa};
  const req=anchorRequest(anchorEngine);
  assert.equal(env.LARP_CARD_TIMES,'0');
  assertSafeSubmission(env,req);
  for(const key of ['LARP_GPU_TIMING','larp_gpu_timing','JJAM_GPU_SUMS','jjam_gpu_sums'])
    assert.throws(()=>assertSafeSubmission({...env,[key]:'0'},req));
  assert.throws(()=>assertSafeSubmission(env,{...req,tracePreset:'gpu-groups'}));
  assert.throws(()=>assertSafeSubmission(env,{...req,memory:{...req.memory,...group}}));
});

test('pinned GPU groups keep Anchor quality with the two timing opt-ins and strict QA isolation',
  {skip:pinned?false:'waiting for engine and source digests'},()=>{
  const baseline=anchorRequest(),req=anchorRequest(profileEngine);
  assert.deepEqual(req,{...baseline,sha256:profileEngine,cardTimes:true,fsrTimes:true,thinTraceMs:0,
    tracePreset:'gpu-groups',memory:{...baseline.memory,...group}});
  const env=anchorEnv(paths,dirty,profileEngine);
  assert.deepEqual(env,{...anchorEnv(paths),LARP_FSR_PATH:join(profilePackage,'fsr'),...group});
  const live={...env,...qa};
  const job={...req,balance:'lmb-pad-21',qaPad:true,playerHash,waterReport:true,parkedFixture:'v457',
    lmbReport:true,isolatedPad:true,verified:{engine:profileEngine,source:profileSource}};
  assert.throws(()=>assertSafeSubmission(env,req));
  assertSafeSubmission(live,req);
  assertSafeSubmission(live,job);
  validate(job.balance,job);
  for(const patch of [{sha256:anchorEngine},{cardTimes:false},{fsrTimes:false},{thinTraceMs:5},
    {tracePreset:'card-lists'},{tracePreset:undefined},{memory:baseline.memory},{cap:30},{guardProfile:true},
    {rtBuildFlags:'title'},{retainUploads:true},{cardSnapshot:true},{requiredPages:32768},
    {verified:{engine:anchorEngine,source:profileSource}},{verified:{engine:profileEngine,source:'wrong'}},
    {qaPad:false},{qaDrive:true},{isolatedPad:false},{parkedFixture:'v456'}]){
    assert.throws(()=>validate(job.balance,{...job,...patch}));
    assert.throws(()=>assertSafeSubmission(live,{...job,...patch}));
  }
  for(const key of [...Object.keys(qa),...Object.keys(group),'LARP_UPSCALER','LARP_FSR_PATH','LARP_THIN_TRACE_MS',
    'LARP_ONE_QUEUE','JJAM_TILE_LOG','LARP_D3D12_DRED','LARP_RT','LARP_FRAME_GENERATION']){
    const partial={...live};delete partial[key];
    assert.throws(()=>assertSafeSubmission(partial,req));
    assert.throws(()=>assertSafeSubmission({...live,[key.toLowerCase()]:live[key]},req));
  }
  for(const patch of [{LARP_GPU_TIMING:'0'},{larp_gpu_timing:'1'},{LARP_THIN_TRACE_MS:'5'},
    {LARP_INPUT_SCRIPT:'x'},{JJAM_QA_DRIVE:'1'},{JJAM_GPU_SUMS:'0'},{LARP_CARD_TIMES:'0'},
    {JJAM_LMB_RETAIN:'1'},{JJAM_LMB_SNAPSHOT:'1'},{LARP_SEND_AS_PREPARED:'live'}])
    assert.throws(()=>assertSafeSubmission({...live,...patch},req));
});
