import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {groups} from './lmb-gpu-review.mjs';
import {nativeProfileProof} from './lmb-anchor-metrics.mjs';
import {anchorRequest,nativePackage,nativeProfileEngine,nativeProfileSource} from './pilot-quality.mjs';
import {location} from './pilot-review.mjs';
import {sha} from './shadow-local.mjs';
import {base,read} from './vram-package.mjs';

// Exercise the native decoder against #19's real route samples. All timer
// records below are synthetic, in memory only and never used as trial results.
const {req:prior,run}=location('lmb-pad-19');
const log=read(join(run,'play.log.err')).toString();
const baseline=JSON.parse(read(join(base,'reports/vram/lmb-native/review-19.json')));
const files=JSON.parse(read(join(nativePackage,'files.json')));
files['Jjamppong.exe']=nativeProfileEngine;
const req={...prior,...anchorRequest(nativeProfileEngine),qaPad:true,balance:'lmb-pad-30',
 verified:{...prior.verified,engine:nativeProfileEngine,source:nativeProfileSource,manifest:sha(JSON.stringify(files,null,2)+'\n')}};
const {window}=baseline;
function timing(seconds){
 const at=new Date(Date.parse(window.startUtc)+seconds*1000).toISOString();
 const prefix=at+'  INFO larp_gpu::';
 const sums=prefix+'jjam_sums: Jjamppong GPU sums v1 queue=';
 return [
   sums+'graphics frames=2 hz=1000000 kinds=2 stretches=4 total=200 draw=80 compute=120 fsr=0 layer=0 other=0 min_us=25 draw_tail=0 compute_tail=0 fsr_errors=0 entries=compute.abcdef0123456789.120,pixel.0123456789abcdef.80',
   sums+'compute frames=2 hz=0 kinds=0 stretches=0 total=0 draw=0 compute=0 fsr=0 layer=0 other=0 min_us=25 draw_tail=0 compute_tail=0 fsr_errors=0 entries=-',
   prefix+"cardzones: the card's time by what ran (LARP_CARD_TIMES), per frame over 2 frames: graphics queue 0.10 ms in 2 kinds, compute queue 0.00 ms in 0 kinds, 0.0 marks not taken (list full); the heaviest as ms a frame (stretches a frame, the longest stretch in ms): compute 0.060 (1.0, 0.060); draw 0.040 (1.0, 0.040); the draws of all pipelines by their last stage's program (the pixel program where there is one), the heaviest thirty of 1 as ms a frame: pixel 0.040"
 ].join('\n');
}
const timers=[-3,5,10,15,20,65].map(timing).join('\n');
const raw=Buffer.from(log+'\n'+timers+'\n');
const review={...baseline,id:req.balance,exe:req.sha256,source:req.verified.source,logHash:sha(raw)};
test('native profile keeps #19 render controls and clips paired GPU reports',()=>{
 const {native,gpuTimers}=nativeProfileProof(req,review,raw);
 assert.deepEqual(native,baseline.native);
 assert.equal(gpuTimers.reports,3);
 assert.equal(gpuTimers.frames,6);
 const {queues}=groups(timers,window,{native:true});
 assert.equal(queues.graphics.perFrame.fsr,0);
 assert.equal(queues.graphics.perFrame.compute,0.06);
 assert.equal(queues.compute.perFrame.total,null);
});
test('rejects different quality, executable, save, package or timer controls',()=>{
 for(const change of [{mode:'quality'},{scale:1.5},{output:[2560,1440]},{cap:60},{rt:'off'},{fg:true},
    {oneQueue:false},{cardTimes:false},{fsrTimes:true},{tracePreset:'off'},{test:{...req.test,af:1}},
    {memory:{...req.memory,JJAM_GPU_SUMS:'0'}},{memory:{...req.memory,LARP_UPSCALER:'fsr'}},
    {fullDigest:'0'.repeat(64)},{sha256:prior.sha256},{verified:{...req.verified,manifest:prior.verified.manifest}}])
   assert.throws(()=>nativeProfileProof({...req,...change},review,raw),/drift from #19/);
});
test('native profile requires both native frame proof and paired raw timers',()=>{
 assert.throws(()=>nativeProfileProof(req,{...review,dispatches:1},raw));
 assert.throws(()=>nativeProfileProof(req,{...review,native:{...review.native,rtTier:'1.0'}},raw));
 assert.throws(()=>nativeProfileProof(req,review,Buffer.from(log)),/log changed/);
 assert.throws(()=>nativeProfileProof(req,{...review,logHash:sha(log)},Buffer.from(log)),/insufficient complete/);
 const altered=Buffer.from(raw.toString().replaceAll('color_w=3840','color_w=2560'));
 assert.notEqual(sha(altered),sha(raw));
 assert.throws(()=>nativeProfileProof(req,{...review,logHash:sha(altered)},altered));
});
test('native checks both queues, discarded reports, FSR labels and printed missing marks',()=>{
 const parse=text=>groups(text,window,{native:true});
 assert.throws(()=>parse(timers.replace('draw=80 compute=120 fsr=0','draw=79 compute=120 fsr=1').replace('abcdef.80','abcdef.79')),/FSR/);
 assert.throws(()=>parse(timers.replace('fsr_errors=0 entries=-','fsr_errors=1 entries=-')),/FSR/);
 assert.throws(()=>parse(timers+'\nJjamppong FSR dispatch render_w=2560'),/FSR/);
 assert.throws(()=>parse(timers.replaceAll('0.0 marks','0.5 marks')),/marks lost/);
 assert.throws(()=>parse(timers.split('\n').slice(1).join('\n')),/missing or reordered queue/);
});
