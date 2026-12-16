import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {receipts,summarize,unprofiled,reference} from './lmb-unprofiled47-review.mjs';

const lab=join(base,'reports/vram/lmb-refit46');
const load=k=>JSON.parse(read(join(lab,k+'-46.json')));
const {run,folder,arm,req}=location('lmb-pad-46');
const item=k=>JSON.parse(read(join(folder,k+'-'+arm+'.json')));
const prior={req,warm:item('warm'),seed:item('seed')};
const current=structuredClone(prior);
const id='lmb-pad-47';
current.warm.mode=current.req.balance=id;
current.req.cardTimes=current.req.fsrTimes=false;
current.req.memory.LARP_CARD_TIMES='0';
delete current.req.memory.JJAM_GPU_SUMS;
delete current.req.tracePreset;
test('47 only changes GPU instrumentation and the trial label',()=>{
 receipts(prior,current);
 for(const mutate of [
   a=>a.req.balance='lmb-pad-46',a=>a.req.cardTimes=true,a=>a.req.fsrTimes=true,
   a=>a.req.tracePreset='gpu-groups',a=>a.req.memory.LARP_CARD_TIMES='1',
   a=>a.req.memory.JJAM_GPU_SUMS='0',a=>a.req.memory.LARP_GPU_TIMING='0',
   a=>delete a.req.memory.JJAM_RT_REFIT_READY,a=>delete a.req.memory.JJAM_RT_REFIT_SCRATCH,
   a=>a.req.cap=30,a=>a.req.test.distance=1,a=>a.req.sha256='0'.repeat(64),
   a=>a.req.verified.manifest='0'.repeat(64),a=>a.req.snapshotSha256='x',
   a=>a.seed.slots.SARC0015='v456',a=>a.warm.mode='lmb-pad-46',a=>a.warm.sha256='changed'
 ]){
   const changed=structuredClone(current);
   mutate(changed);
   assert.throws(()=>receipts(prior,changed),String(mutate));
 }
});
test('reject GPU profiling markers even if the input requested no profiling',()=>{
 unprofiled('Jjamppong water interval v1 through=3 timed=true present_us=8 gpu_wait_us=4');
 for(const marker of ['LARP_GPU_TIMING','JJAM_GPU_SUMS','(LARP_CARD_TIMES)','larp_gpu::cardzones:',
   'larp_gpu::jjam_sums:','Jjamppong GPU sums v1 queue=graphics','the card’s time by command (timing run)',
   "the timing run's waits past the timed commands",'slow list command, 1.2 ms'])
   assert.throws(()=>unprofiled('before\n'+marker+'\nafter'),/unexpected detailed/);
 assert.throws(()=>unprofiled(read(join(run,'play.log.err')).toString()),/unexpected detailed/);
});

// Reuse only the control's timing inputs in memory. This is not trial 47 evidence.
function fixture(){
 const raw=Buffer.from(read(join(run,'play.log.err')).toString().split('\n',1)[0]+'\n');
 const review={...load('review'),id,logHash:sha(raw)};
 return [review,raw,read(join(run,'frametimes.us')),read(join(lab,'memory-46.ndjson')),load('outcome').exit];
}
test('recompute exact low 1%, first complete minute and independent OS overlap coverage',()=>{
 const metrics=summarize(...fixture()),original=load('metrics');
 for(const key of ['tail','gpu','window','peakDedicatedBytes','framesSHA256','memorySHA256'])
   assert.deepEqual(metrics[key],original[key]);
 assert(metrics.inWindow.samples>0&&metrics.inWindow.peakDedicatedBytes<=metrics.peakDedicatedBytes);
});
test('reject malformed or inconsistent evidence instead of reporting a successful minute',()=>{
 const args=fixture();
 for(const change of [
   a=>a[0].id='lmb-pad-46',a=>a[4].code=1,a=>a[4].signal='SIGINT',a=>a[0].dispatches=0,
   a=>a[0].anchors.mode='Off',a=>a[0].window.low1Fps++,a=>a[0].window.bothRatesMet=true,
   a=>a[0].slowest[0].frame++,a=>a[0].window.first++,a=>a[0].window.traceHash='invalid',
   a=>a[0].window.minLow1Fps=45,a=>a[1]=Buffer.from('short'),a=>a[2]=a[2].subarray(0,-1),
   a=>a[3]=Buffer.from(a[3].toString().replace(/"dedicatedBytes":\d+/,'"dedicatedBytes":-1')),
   a=>a[3]=Buffer.from(a[3].toString().replace('play-lmb-refit46','play-lmb-refit45')),
   a=>a[3]=Buffer.from(a[3].toString().split(/\r?\n/).slice(0,10).join('\n'))
 ]){
   const changed=[structuredClone(args[0]),...args.slice(1,4),structuredClone(args[4])];
   change(changed);
   assert.throws(()=>summarize(...changed),String(change));
 }
});
test('the fixed trial 46 outputs still reproduce byte for byte',async()=>{
 assert.equal((await reference()).review.id,'lmb-pad-46');
});
