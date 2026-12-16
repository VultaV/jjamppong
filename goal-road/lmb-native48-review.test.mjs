import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {sha} from './shadow-local.mjs';
import {stage} from './water-stage.mjs';
import * as q from './pilot-quality.mjs';
import {receipts,reference,minute,settings,memoryStats} from './lmb-native48-review.mjs';

const root=join(base,'reports/vram');
const control=location('lmb-pad-19'),{run,req,folder}=control;
const raw=read(join(run,'play.log.err')),times=read(join(run,'frametimes.us'));
const review=JSON.parse(read(join(root,'lmb-native/review-19.json')));
const row=k=>JSON.parse(read(join(folder,k+'-pad-19.json')));
const expected={req,warm:row('warm'),seed:row('seed')};
const title=n=>read(join(location('lmb-pad-'+n).run,'play.log')).toString();

test('native patch is identical to 32 on the 46 scratch source tree',()=>{
 const info=stage(false,'native48');
 assert.equal(info.origin,q.scratchSource);
 assert.equal(info.output,'8cd3b03d0af50e4ab67bd49b6f61d127a33064cf7be1e2c41e71d10d8c2f20c0');
 assert.deepEqual(info.changed,JSON.parse(read(join(root,'lmb-native-profile/stage.json'))).changed);
});
test('fixed settings, seed, INI, memory policy and shader preparation',()=>{
 receipts(expected);
 const current=structuredClone(expected),r=current.req;
 r.balance=current.warm.mode='lmb-pad-48';
 r.sha256=r.verified.engine=q.native48Engine;
 r.verified.source=q.native48Source;
 const original=JSON.parse(read(join(q.nativePackage,'files.json')));
 r.verified.manifest=sha(JSON.stringify({...original,'Jjamppong.exe':r.sha256},null,2)+'\n');
 r.memory.JJAM_RT_REFIT_SCRATCH=r.memory.JJAM_RT_REFIT_READY='1';
 if(/^[A-F0-9]{64}$/.test(q.native48Engine))receipts(current);
 else assert.throws(()=>receipts(current),'unbound engine rejected');
 for(const mutate of [x=>x.req.requiredPages=16384,x=>x.req.cap=60,x=>x.req.fg=true,
   x=>x.req.nativeIniSha256='bad',x=>x.req.memory.LARP_GPU_TIMING='0',x=>x.req.memory.LARP_CARD_TIMES='1',
   x=>x.req.memory.LARP_UPSCALER='fsr',x=>x.seed.slots.SARC0015='v456',x=>x.warm.stats.shaders.entries--,
   x=>x.req.rt='off',x=>x.req.test.distance=1,x=>x.req.verified.manifest='wrong']){
   for(const source of [expected,current]){
     const changed=structuredClone(source);
     mutate(changed);
     assert.throws(()=>receipts(changed),String(mutate));
   }
 }
 for(const k of ['JJAM_RT_REFIT_SCRATCH','JJAM_RT_REFIT_READY']){
   const changed=structuredClone(current);
   delete changed.req.memory[k];
   assert.throws(()=>receipts(changed));
 }
});
test('native proof, timing, capture coverage and 1% low fail closed on drift',()=>{
 const measured=minute(req,review,raw,times);
 assert.equal(measured.low1Fps,25.588652);
 for(const mutate of [x=>x.native.pages=16384,x=>x.dispatches=1,x=>x.presentSamples--,x=>x.matchedMrt++,
   x=>x.window.low1Fps=30,x=>x.window.targetFps=60,x=>x.window.minLow1Fps=20,x=>x.slowest[0].us++,
   x=>x.anchors.mode='Off',x=>x.native.samplesByFrameThird.pop(),x=>x.window.traceHash='corrupt']){
   const next=structuredClone(review);
   mutate(next);
   assert.throws(()=>minute(req,next,raw,times),String(mutate));
 }
 for(const s of ['LARP_GPU_TIMING','Jjamppong GPU sums v1 queue=graphics','(LARP_CARD_TIMES)']){
   const changed=Buffer.from(raw.toString()+s+'\n');
   assert.throws(()=>minute(req,{...review,logHash:sha(changed)},changed,times),/unexpected detailed/);
 }
 assert.throws(()=>minute(req,review,raw,times.subarray(0,-1)),/truncated/);
});
test('require both the identical native first apply and the full 48 quality snapshot',()=>{
 const first=title(32).split(/\r?\n/).find(l=>l.includes("the title's first settings apply:"));
 // Combine old native override line with rows from an older observer only in memory.
 const rows=title(42).split(/\r?\n/).filter(l=>l.startsWith('Jjamppong first quality '));
 const fixture=[...rows,first].join('\n');
 assert.equal(settings(first,fixture).rows.length,23);
 assert.throws(()=>settings(first,first));
 assert.throws(()=>settings(first,fixture.replace('frame_rate 30','frame_rate 60')));
 assert.throws(()=>settings(first,fixture+'\n'+first));
 assert.throws(()=>settings(first,fixture.replace('override=false','override=true')));
});
test('Windows counters require the correct binary package and contiguous coverage',()=>{
 const memory=read(join(root,'lmb-native/memory-19.ndjson'));
 const text=memory.toString().replaceAll('"package":"play-lmb-native"','"package":"play-lmb-native48"');
 const check=data=>memoryStats(data,review.window,raw.toString().split(' ',1)[0],JSON.parse(read(join(run,'exit.json'))).at);
 assert.equal(check(Buffer.from(text)).gpu.meanPct,96.5984);
 assert.throws(()=>check(memory));
 assert.throws(()=>check(text.replace(/"dedicatedBytes":\d+/,'"dedicatedBytes":-1')));
 assert.throws(()=>check(text.split(/\r?\n/).slice(1).join('\n')));
});
test('both native controls reproduce from raw traces with identical first-apply lines',async()=>{
 const a=await reference(19),b=await reference(32);
 assert.equal(a.first,b.first);
 assert.equal(b.review.window.fps,26.209);
 assert.equal(b.review.window.low1Fps,24.746273);
});
