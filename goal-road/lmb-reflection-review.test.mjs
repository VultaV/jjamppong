// Use only completed trial 42 and in-memory mutations. Never inspect the live trial.
import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {receipts,reference,reflectionOnly,summarize} from './lmb-reflection-review.mjs';
import {base,read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {reflectionArm,reflectionRequest} from './lmb-reflection43.mjs';

const {folder,run,req}=location('lmb-pad-42');
const lab=join(base,'reports/vram/lmb-triple');
const prior={req,seed:JSON.parse(read(join(folder,'seed-pad-42.json'))),
 warm:JSON.parse(read(join(folder,'warm-pad-42.json')))};
const current={req:{...req,...reflectionRequest,balance:reflectionArm},
 seed:{slots:req.slots,digest:reflectionRequest.inputSha256,fullDigest:reflectionRequest.fullDigest},
 warm:{...prior.warm,mode:reflectionArm}};
const before=read(join(run,'play.log')).toString();
const after=before.replace("rt_directional_shadows high (the title's low)",
 "reflection_quality high (the title's low), rt_directional_shadows high (the title's low)")
 .replace('reflection_quality initial=0 actual=0 override=false initial_name=low actual_name=low',
 'reflection_quality initial=0 actual=2 override=true initial_name=low actual_name=high');

test('replay and pinned receipts agree on the completed triple control',async()=>{
 const reference42=await reference();
 assert.deepEqual(reference42.prior,prior);
 assert.equal(reference42.controlLog,before);
 assert.equal(reference42.baseline.window.fps,35.641);
 assert.equal(reference42.previousGpu.card.frames,1980);
});
test('one changed startup file, both inventory digests and the same warm seed are mandatory',()=>{
 assert.match(receipts(prior,current).request,/^[a-f0-9]{64}$/);
 for(const alter of [
   x=>x.req.balance=req.balance,
   x=>x.req.extra=true,
   x=>x.req.reflectionIni='default',
   x=>x.req.fullDigest=req.fullDigest,
   x=>x.req.rtShadows.local='low',
   x=>x.req.verified.engine='0'.repeat(64),
   x=>x.seed.digest=req.inputSha256,
   x=>x.seed.slots.SARC0015='v458',
   x=>x.warm.mode=req.balance,
   x=>x.warm.stats.shaders.entries++
 ]){
   const altered=structuredClone(current);
   alter(altered);
   assert.throws(()=>receipts(prior,altered));
 }
});
test('all 23 first-apply observations agree with the two override receipts',()=>{
 const settings=reflectionOnly(before,after);
 assert.equal(settings.length,23);
 assert.deepEqual(settings.find(r=>r.key==='reflection_quality').after,{label:'high',number:2});
 assert.equal(settings.find(r=>r.key==='water_reflection_ssr').after.label,'on');
 for(const altered of [
   before,after.replace("reflection_quality high (the title's low), ",''),
   after.replace('reflection_quality initial=0 actual=2','reflection_quality initial=0 actual=0'),
   after.replace('reflection_quality initial=0 actual=2 override=true','reflection_quality initial=0 actual=2 override=false'),
   after.replace('mirror_quality initial=2','mirror_quality initial=1'),
   after.replace('water_reflection_ssr initial=1','water_reflection_ssr initial=0'),
   after.replace('draw_scale 115%','extra 1, draw_scale 115%'),
   after.replace('Jjamppong first quality water_quality','missing water_quality'),
   after+'\n'+after.split(/\r?\n/).find(row=>row.startsWith('Jjamppong first quality water_quality'))
 ])assert.throws(()=>reflectionOnly(before,altered));
});

const review=JSON.parse(read(join(lab,'review-42.json')));
const raw=read(join(run,'play.log.err')),times=read(join(run,'frametimes.us'));
const memory=read(join(lab,'memory-42.ndjson')),exit=JSON.parse(read(join(run,'exit.json')));
test('the independent output directory calculation reproduces control rates, utilization and GPU groups',()=>{
 const {metrics,gpu}=summarize(review,raw,times,memory,exit);
 const previous=JSON.parse(read(join(lab,'metrics-42.json')));
 assert.deepEqual(gpu,JSON.parse(read(join(lab,'gpu-42.json'))));
 for(const key of ['reviewSHA256','memorySHA256','logSHA256','framesSHA256','window','gpu'])
   assert.deepEqual(metrics[key],previous[key]);
 assert.equal(metrics.tail.low1Fps,previous.tail.low1Fps);
});
test('a partial trace, a different process, a fabricated low or an unclean exit cannot be scored',()=>{
 assert.throws(()=>summarize(review,raw,times,memory,{...exit,signal:'SIGINT'}));
 assert.throws(()=>summarize(review,raw.subarray(0,-1),times,memory,exit));
 assert.throws(()=>summarize(review,raw,times.subarray(0,40),memory,exit));
 const fabricated=structuredClone(review);
 fabricated.window.low1Fps++;
 assert.throws(()=>summarize(fabricated,raw,times,memory,exit));
 const mixed=Buffer.from(memory.toString().replace('play-lmb-triple','play-lmb-flight'));
 assert.throws(()=>summarize(review,raw,times,mixed,exit));
});
