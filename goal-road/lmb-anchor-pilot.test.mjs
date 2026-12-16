import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {anchorEnv,anchorRequest,anchorEngine,anchorSource,anchorPackage,focusSource,focusRequest,isMinute,isQuality} from './pilot-quality.mjs';
import {assertSafeSubmission} from './water-run.mjs';
import {validate,minuteClear} from './water-pilot.mjs';
import {playerHash} from './launch.mjs';
import {base} from './vram-package.mjs';
import {copyEngine,copySource,copyPackage,byEngine,byMode} from './pilot-quality.mjs';
const id='lmb-pad-17';
const job={...anchorRequest(),balance:id,qaPad:true,playerHash,waterReport:true,
  parkedFixture:'v457',lmbReport:true,isolatedPad:true,verified:{engine:anchorEngine,source:anchorSource}};
test('RT ownership binds source, preset, capture and controller',()=>{
 validate(id,job);
 assert(isMinute(job.sha256)&&isQuality(job.sha256));
 for(const bad of [{rtPace:true},{anchorMode:'Observe'},{anchorMode:undefined},{hostMap:'base'},
     {verified:{engine:anchorEngine,source:focusSource}},{minuteProtocol:0},{tileLog:false},{parkedFixture:'v456'}])
    assert.throws(()=>validate(id,{...job,...bad}));
 const other=focusRequest('base');
 assert.throws(()=>validate(id,{...job,...other,verified:{engine:other.sha256,source:focusSource}}));
});
test('RT owner trial has a pinned, unmixed, diagnostic environment',()=>{
 const e=anchorEnv({data:'d',cache:'c',frames:'f',trace:'t'},
   {jjam_rt_anchor:'off',JJAM_LMB_HOST_MAP:'mix16',JJAM_RT_PRESSURE_IDLE:'1',LARP_SEND_AS_PREPARED:'live',JJAM_RT_PACE:'1'});
 const ok={...e,JJAM_QA_MINUTE:'1',JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457'};
 assert.equal(e.LARP_FSR_PATH,join(anchorPackage,'fsr'));
 assertSafeSubmission(ok,job);
 for(const bad of [{JJAM_RT_ANCHOR:'observe'},{JJAM_LMB_HOST_MAP:'base'},{jjam_rt_anchor:'off'},
   {JJAM_RT_PACE:'1'},{LARP_D3D12_DRED:'0'},{JJAM_RT_PRESSURE_IDLE:'1'},{LARP_VIEW_STRIPES:'0'},
   {LARP_SEND_AS_PREPARED:'live'},{LARP_FSR_PATH:'u'},{JJAM_TILE_LOG:'0'}])
   assert.throws(()=>assertSafeSubmission({...ok,...bad},job));
});
test('the previous scheduled screenshot must finish before the camera run',()=>{
 const marker=n=>'Jjamppong presentation route frame='+n+' swap_w=3840\n';
 const frames=join(base,'play-lmb/logs/2026-12-15T17-35-51-452Z-4k60-lmb-pad-14/frames');
 assert(!minuteClear(marker(4026),frames));
 assert(!minuteClear(marker(4087),frames));
 assert(minuteClear(marker(4148),frames));
 assert(!minuteClear(marker(4148),join(frames,'bench')));
});
test('the copy preset is pinned to its own binary and must explicitly opt into both paths',()=>{
 const request={...job,...anchorRequest(copyEngine),balance:id,qaPad:true,verified:{engine:copyEngine,source:copySource}};
 assert.equal(byMode('copy'),byEngine(copyEngine));
 validate(id,request);
 assert.throws(()=>validate(id,{...request,cardSnapshot:false}));
 assert.throws(()=>validate(id,{...request,verified:job.verified}));
 assert.throws(()=>validate(id,{...job,cardSnapshot:true}));
 const env={...anchorEnv({data:'d',cache:'c',frames:'f',trace:'t'},{jjam_lmb_snapshot:'0'},copyEngine),
   JJAM_QA_MINUTE:'1',JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457'};
 assert.equal(env.LARP_FSR_PATH,join(copyPackage,'fsr'));
 assertSafeSubmission(env,request);
 assert.throws(()=>assertSafeSubmission({...env,JJAM_LMB_SNAPSHOT:'0'},request));
 assert.throws(()=>assertSafeSubmission({...env,jjam_lmb_snapshot:'1'},request));
 assert.throws(()=>assertSafeSubmission(env,job));
});
