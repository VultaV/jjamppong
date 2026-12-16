import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {qEngine,qPackage,qualityProof,qualityRequest,qualityEnv,drawnArm} from './pilot-quality.mjs';
import {validate} from './water-pilot.mjs';
import {pilotEngine,assertSafeSubmission,waterEnv} from './water-run.mjs';
import {playerHash} from './launch.mjs';
const paths={data:'d',cache:'c',frames:'f',trace:'t'};
test('no implicit or live split mode after the pad-12 device loss',()=>{
 const parent={LARP_SEND_AS_PREPARED:'1',LARP_SEND_AS_PREPARED_PARTS:'3',LARP_ONE_QUEUE:'0'};
 assert.throws(()=>qualityEnv(paths,parent,false,'split'));
 const normal=qualityEnv(paths,parent);
 assertSafeSubmission(normal,qualityRequest());
 assertSafeSubmission(waterEnv(paths,parent),{sha256:pilotEngine});
 assertSafeSubmission(qualityEnv(paths,parent,false,'plan'),qualityRequest(false,'plan'));
 for(const v of [undefined,null,'1','on','report','',false,'0 '])assert.throws(()=>assertSafeSubmission({...normal,LARP_SEND_AS_PREPARED:v},qualityRequest()));
 assert.throws(()=>assertSafeSubmission({...normal,larp_send_as_prepared:'1'},qualityRequest()));
 assert.throws(()=>assertSafeSubmission(normal,{...qualityRequest(),submissionSplit:2}));
 for(const message of ['order_violations=1','sent_with_unsent_dependency=2','unmatched=1;','order_violations: group']){
   assert.throws(()=>qualityProof('WARN larp_gpu::host::sendprep: '+message+'\n'),/submission validation/);
 }
});
test('submission planning only requests a two-way report and preserves queue behavior',()=>{
 const parent={LARP_SEND_AS_PREPARED:'1',LARP_SEND_AS_PREPARED_PARTS:'3',LARP_GPU_TIMING:'0'};
 const req=qualityRequest(false,'plan');
 const r={...req,balance:'lmb-pad-11',playerHash,isolatedPad:true,lmbReport:true,waterReport:true,verified:{engine:qEngine},qaPad:true};
 validate(r.balance,r);
 assert.deepEqual(qualityEnv(paths,parent,false,'plan'),{...qualityEnv(paths,parent),LARP_SEND_AS_PREPARED:'report',LARP_SEND_AS_PREPARED_PARTS:'2'});
 assert.throws(()=>validate(r.balance,{...r,memory:{...r.memory,LARP_SEND_AS_PREPARED:'1'}}));
});
test('prior draw list cannot silently alter a native, control or profiling run',()=>{
 const check=(...a)=>drawnArm('pad-10',true,...a);
 assert.equal(check(true,false,false,true),true);
 for(const args of [[false,false,false,true],[true,true,false,true],[true,false,true,true],[true,false,false,false]])
  assert.throws(()=>check(...args));
 assert.throws(()=>drawnArm('pad-9',true,true,false,false,true));
});
test('diagnostic arm changes only card timings and long-list diagnostics',()=>{
 const dirty={LARP_CARD_TIMES:'bogus',LARP_THIN_TRACE_MS:'888',LARP_RT_FAST_TRACE:'0'};
 const baseline=qualityEnv(paths,dirty);
 assert.equal(baseline.LARP_CARD_TIMES,'0');assert.equal(baseline.LARP_THIN_TRACE_MS,'0');
 assert.deepEqual(qualityEnv(paths,dirty,false,true),{...baseline,LARP_CARD_TIMES:'1',LARP_THIN_TRACE_MS:'5'});
 for(const value of ['yes',1,null])assert.throws(()=>qualityRequest(false,value));
 assert.throws(()=>qualityRequest(true,true));
 const r={...qualityRequest(false,true),balance:'lmb-pad-9',playerHash,isolatedPad:true,lmbReport:true,waterReport:true,verified:{engine:qEngine},qaPad:true};
 validate(r.balance,r);
 for(const change of [{rtBuildFlags:'title'},{thinTraceMs:0},{cardTimes:false},{tracePreset:'another'},{tracePreset:undefined},{memory:qualityRequest().memory}])
  assert.throws(()=>validate(r.balance,{...r,...change}));
});
test('Quality profiles keep RT and matched FSR Quality with no inherited controls',()=>{
 const env=qualityEnv(paths,{LARP_GPU_TIMING:'1',JJAM_QA_DRIVE:'1',VICTORY_SPOOF:'1',LARP_FRAME_GENERATION:'dlss',LARP_UPSCALER_SCALE:'0.25'});
 assert.equal(env.LARP_FSR_PATH,join(qPackage,'fsr'));
 assert.equal(env.LARP_RT,'hardware');assert.equal(env.LARP_UPSCALER,'fsr');
 assert.equal(env.LARP_UPSCALER_SCALE,String(2/3));assert.equal(env.LARP_FRAME_GENERATION,'off');
 assert.equal(env.LARP_FRAME_RATE,'60');assert.equal(env.LARP_ULTRAWIDE,'0');
 assert.equal(env.LARP_GPU_TIMING,undefined);assert.equal(env.JJAM_QA_DRIVE,undefined);
 assert.equal(env.VICTORY_SPOOF,undefined);
});
test('Native and Quality requests are not interchangeable',()=>{
 const r={...qualityRequest(),balance:'lmb-pad-7',playerHash,isolatedPad:true,lmbReport:true,waterReport:true,verified:{engine:qEngine},qaPad:true};
 validate('lmb-pad-7',r);
 for(const change of [{sha256:pilotEngine},{scale:.5},{cap:30},{mode:'off'},{rt:'off'},{fg:true},{guardProfile:true},{requiredPages:32768},{requiredExtent:'3840x2160'},{memory:{}},{qaDrive:true},{cardTimes:true},{qaPad:false}])
   assert.throws(()=>validate('lmb-pad-7',{...r,...change}));
});
test('A valid 1440p to 4K FSR dispatch must follow the pipeline barrier',()=>{
 const ready="2026-12-15T10:00:01.100Z  INFO larp_gpu::pipeline::make: pipelines: the title's render phases are built, it was held until every queued pipeline was made\n";
 const ok='2026-12-15T10:00:02.000Z  INFO larp_gpu::fsr: Jjamppong FSR dispatch render_w=2560 render_h=1440 output_w=3840 output_h=2160 sharpness=0.20000000298023224\n';
 assert.equal(qualityProof(ready+ok).length,1);
 assert.equal(qualityProof(ready+ok.trim()).length,0);
 assert.equal(qualityProof(ok).length,0);
 assert.equal(qualityProof(ok.replace('02.000','01.000')+ready).length,0);
 for(const line of [ok.replace('1440','1080'),ok.replace('3840','2560'),ok.replace('0.2','0.7'),'Jjamppong presentation route running=true\n','host ray tracing: off\n','FSR: context failed\n'])
   assert.throws(()=>qualityProof(ready+ok+line));
});
