import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {playerHash} from './launch.mjs';
import {base} from './vram-package.mjs';
import {anchorEnv,anchorRequest,byMode,byEngine,exactEngine,exactSource,exactPackage,
  anchorEngine,profileEngine,retainEngine,isMinute,isQuality} from './pilot-quality.mjs';
import {minuteMode,cameraDeadline} from './pilot-check.mjs';
import {launchMode} from './water-auto.mjs';
import {validate} from './water-pilot.mjs';
import {assertReleaseAllowed,assertSafeSubmission} from './water-run.mjs';

const paths={data:'d',cache:'c',trace:'t',frames:'f'};
const qa={JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const exact={JJAM_LMB_ZERO_PRODUCT:'1'};
const balance='lmb-pad-24';
const pinned={skip:exactEngine==='PENDING_EXACT'?'waiting for exact executable digest':false};
const ready="2026-12-15T19:29:46.399639Z  INFO larp_gpu::pipeline::make: pipelines: the title's render phases are built, it was held until every queued pipeline was made queued_at_its_start=10457 ms=5934\n";

test('exact routing requires an independent pinned executable, Quality and pitch',()=>{
  assert.equal(minuteMode('quality-exact-prepared',true,false),'exact');
  assert.equal(launchMode(true,true,false,false,false,'exact'),'exact-play');
  assert.equal(byMode('exact').stage,'zero-product');
  assert.equal(exactPackage,join(base,'play-lmb-exact'));
  assert.equal(exactSource,'088fd677ff291fc6bf2990840438181a4e46089ec5abb48b31ddff70f5049e53');
  assert.throws(()=>minuteMode('quality-exact',false,false));
  assert.throws(()=>minuteMode('quality-exact',true,true));
  for(const args of [[true,false,false,false,false],[false,true,false,false,false],[true,true,false,'plan',false],
      [true,true,false,true,false],[true,true,true,false,false],[true,true,false,false,true]])
    assert.throws(()=>launchMode(...args,'exact'));
  assert.throws(()=>assertReleaseAllowed('play',profileEngine,'exact'));
  assert.throws(()=>assertReleaseAllowed('play',exactEngine,'profile'));
  assert.throws(()=>assertReleaseAllowed('play',retainEngine,'retain'),/relay timeout/);
  if(exactEngine==='PENDING_EXACT'){
    assert.throws(()=>assertReleaseAllowed('play',exactEngine,'exact'));
    assert.throws(()=>anchorRequest(exactEngine));
    assert.throws(()=>anchorEnv(paths,{},exactEngine));
  }else{
    assert.equal(byEngine(exactEngine),byMode('exact'));
    assert(isQuality(exactEngine)&&isMinute(exactEngine));
    assertReleaseAllowed('play',exactEngine,'exact');
  }
});

test('unrelated runs never inherit the translator feature or compilation wait',()=>{
  for(const hash of [profileEngine,anchorEngine]){
    const env={...anchorEnv(paths,exact,hash),...qa};
    const req=anchorRequest(hash);
    assertSafeSubmission(env,req);
    for(const key of ['JJAM_LMB_ZERO_PRODUCT','jjam_lmb_zero_product']){
      assert.throws(()=>assertSafeSubmission({...env,[key]:'0'},req));
      assert.throws(()=>assertSafeSubmission(env,{...req,memory:{...req.memory,[key]:'1'}}));
    }
    const end=cameraDeadline(hash,1000);
    assert.equal(end('',1000),151000);
    assert.equal(end(ready,140000),151000);
  }
});

test('exact enables only the translator option on the normal cone, preserving GPU sums',pinned,()=>{
  const profile=anchorRequest(profileEngine),req=anchorRequest(exactEngine);
  assert.deepEqual(req,{...profile,sha256:exactEngine,memory:{...profile.memory,...exact}});
  const env=anchorEnv(paths,{jjam_lmb_zero_product:'0',JJAM_LMB_RETAIN:'1',LARP_SHADER_REPLACE:'ignored',
    LARP_GPU_TIMING:'0',LARP_CARD_WAIT_BOUND_S:'9999',LARP_SEND_AS_PREPARED:'live'},exactEngine);
  assert.deepEqual(env,{...anchorEnv(paths,{},profileEngine),...exact,LARP_FSR_PATH:join(exactPackage,'fsr')});
  assert.equal(env.LARP_SHADER_REPLACE,join(base,'variants','cone'));
  const live={...env,...qa};
  const job={...req,balance,verified:{engine:exactEngine,source:exactSource},playerHash,qaPad:true,
    isolatedPad:true,lmbReport:true,waterReport:true,parkedFixture:'v457'};
  validate(balance,job);
  assertSafeSubmission(live,job);
  assertSafeSubmission(live,req);
  for(const patch of [{zeroProduct:'ab'.repeat(32)},{zeroProduct:undefined},{sha256:profileEngine},
    {memory:profile.memory},{memory:{...req.memory,JJAM_LMB_ZERO_PRODUCT:'0'}},
    {verified:{engine:exactEngine,source:'wrong'}},{rtPace:true},{cardSnapshot:true},
    {tracePreset:'card-lists'},{retainUploads:true},{cardTimes:false},{fsrTimes:false},{qaDrive:true}]){
    assert.throws(()=>validate(balance,{...job,...patch}));
    assert.throws(()=>assertSafeSubmission(live,{...job,...patch}));
  }
  for(const patch of [{JJAM_LMB_ZERO_PRODUCT:'0'},{jjam_lmb_zero_product:'1'},{LARP_GPU_TIMING:'0'},
      {LARP_CARD_WAIT_BOUND_S:'9999'},{LARP_SHADER_REPLACE:'changed'},{LARP_CARD_TIMES:'0'},
      {JJAM_GPU_SUMS:'0'},{LARP_SEND_AS_PREPARED:'live'},{JJAM_QA_DRIVE:'1'}])
    assert.throws(()=>assertSafeSubmission({...live,...patch},job));
});

test('only the initial render-phase barrier expands the exact camera deadline once',pinned,()=>{
  const end=cameraDeadline(exactEngine,0);
  assert.equal(end('',0),1200000);
  assert.equal(end(ready.trim(),500000),1200000);
  assert.equal(end(ready,520000),670000);
  assert.equal(end(ready,570000),670000);
  assert.equal(cameraDeadline(exactEngine,0)(ready,1200001),1200000);
});
