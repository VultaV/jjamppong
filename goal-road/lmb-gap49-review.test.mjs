import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {sha} from './shadow-local.mjs';
import {summarize} from './lmb-reflection-review.mjs';
import {receipts,copyEvidence,heapReports,difference,measures} from './lmb-gap49-review.mjs';

const dir=join(base,'reports/vram/lmb-refit46');
const load=k=>JSON.parse(read(join(dir,k+'-46.json')));
const {req,run,folder}=location('lmb-pad-46');
const receipt=k=>JSON.parse(read(join(folder,k+'-pad-46.json')));
const prior={req,warm:receipt('warm'),seed:receipt('seed')};
const target=structuredClone(prior);
target.req.balance=target.warm.mode='lmb-pad-49';
target.req.memory.LARP_HEAP_GAP='4096';
const gpu=load('gpu'),raw=read(join(run,'play.log.err')),text=raw.toString();
const review=load('review'),metrics=load('metrics'),refit=load('outcome').refit;

test('only the gap and trial name may differ from the profiled refit control',()=>{
 receipts(prior,target);
 for(const mutate of [x=>x.req.balance='lmb-pad-47',x=>delete x.req.memory.LARP_HEAP_GAP,
   x=>x.req.memory.LARP_HEAP_GAP='2048',x=>x.req.memory.LARP_HEAP_GAP=4096,
   x=>x.req.memory.LARP_HEAP_COALESCE='1',x=>x.req.memory.LARP_HEAP_SCATTER='1',
   x=>x.req.memory.LARP_GPU_TIMING='0',x=>x.req.memory.LARP_CARD_TIMES='0',
   x=>delete x.req.memory.JJAM_GPU_SUMS,x=>x.req.memory.JJAM_RT_REFIT_SCRATCH='0',
   x=>x.req.cardTimes=false,x=>x.req.fsrTimes=false,x=>x.req.reflectionIni='wrong',
   x=>x.req.sha256='bad',x=>x.req.verified.source='wrong',x=>x.req.test.af=8,
   x=>x.req.requiredExtent='3840x2160',x=>x.req.cap=30,x=>x.req.fg=true,
   x=>x.warm.mode='lmb-pad-46',x=>x.warm.sha256='changed',x=>x.seed.fullDigest='changed']){
   const changed=structuredClone(target);
   mutate(changed);
   assert.throws(()=>receipts(prior,changed),String(mutate));
 }
 const wrong=structuredClone(prior);
 wrong.req.memory.LARP_HEAP_GAP='4096';
 assert.throws(()=>receipts(wrong,target));
});
test('replay control GPU, memory and rate data, separating queue waits from copy execution',()=>{
 const output=summarize(review,raw,read(join(run,'frametimes.us')),read(join(dir,'memory-46.ndjson')),
   JSON.parse(read(join(run,'exit.json'))),'refit46');
 assert.deepEqual(output,{metrics,gpu});
 const copy=copyEvidence(text,gpu);
 assert.equal(copy.copyQueueGpuMs,null);
 assert.equal(copy.reports,11);
 assert.equal(copy.frames,1927);
 assert.equal(copy.heap.reports,59);
 const result=measures({review,metrics,gpu,refit,copy});
 for(const [k,v] of Object.entries({fps:34.855,low1Fps:32.679993,graphicsMs:26.029016,fsrMs:1.579751,
   copiesPerFrame:462.028814,copyWaitMs:1.267916,lateMs:0.936098,earlierMs:0.331818,
   scratchShort:46,scratchEmitted:46,scratchUnresolved:0,scratchUnaccounted:0}))assert.equal(result[k],v,k);
 assert.equal(difference(result,{...result,copyWaitMs:1}).copyWaitMs,-0.267916);
 assert.throws(()=>difference(result,{...result,copyWaitMs:null}));
 assert.throws(()=>difference(result,{...result,unknown:0}));
});
test('malformed, reordered or incomplete heap reports cannot masquerade as fewer copies',()=>{
 const rows=text.split(/\r?\n/).filter(line=>line.includes("the fed graphics heap's copies by where they lie")&&
   Date.parse(line.split(' ')[0])>Date.parse(gpu.window.startUtc)&&Date.parse(line.split(' ')[0])<Date.parse(gpu.window.endUtc));
 const ok=rows.join('\n');
 assert.equal(heapReports(ok,gpu.window).reports,rows.length-1);
 for(const bad of ['',ok.replace('within 4096','within 2048'),ok.replace(/\d+\.\d copies;/,'0.0 copies;'),
   rows.slice(2).join('\n'),rows.slice(0,-3).join('\n'),rows.toSpliced(5,1).join('\n'),rows.toSpliced(5,0,rows[5]).join('\n')])
   assert.throws(()=>heapReports(bad,gpu.window));
});
test('incomplete or conflicting GPU evidence cannot be interpreted as a zero wait',()=>{
 for(const mutate of [g=>g.card.coverage.submissionWaitReports--,g=>g.card.submittedWaits=[],
   g=>g.card.submittedWaits.find(w=>w.name.includes('copy queue')).framesListed--,
   g=>g.card.missingMarks.reportsAbovePrintedZero++,g=>g.queues.compute.framesWithKinds++,
   g=>g.queues.graphics.perFrame.fsr=0,g=>g.logSHA256='different']){
   const bad=structuredClone(gpu);
   mutate(bad);
   assert.throws(()=>copyEvidence(text,bad),String(mutate));
 }
 const log=text+'\nLARP_GPU_TIMING\n';
 assert.throws(()=>copyEvidence(log,{...gpu,logSHA256:sha(log)}));
});
