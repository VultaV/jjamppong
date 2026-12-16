// Read-only replay first. Only the CLI write action publishes new trial-49 files.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {reviewMinute} from './pilot-minute-review.mjs';
import {scratchArm,heapGapArm as id,byEngine,assertObserverRoute,validateRefit} from './pilot-quality.mjs';
import {reference as replay46} from './lmb-unprofiled47-review.mjs';
import {buffers,packetReview} from './lmb-triple-review.mjs';
import {reflectionOnly,summarize} from './lmb-reflection-review.mjs';
import {counts,recovery} from './lmb-refit-review.mjs';
import {audit as scenes} from './bogdy-scene.mjs';
import {scatterEvidence} from './lmb-scatter-review.mjs';
import {parseHeapLine} from './scale-heap.mjs';

const lab=join(base,'reports/vram/lmb-gap49');
const encode=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const round=x=>+x.toFixed(6);
const sourceSHA256='8a55c6700590dfb792e34a8bfc7a00613b563295de4fb29acc9689b3fe010ff2';

function inputs({folder,arm,run,req}){
 const load=k=>read(join(folder,k+'-'+arm+'.json'));
 const input=load('input'),seed=load('seed'),warm=load('warm');
 assert(input.equals(read(join(run,'request.json')))&&input.equals(encode(req)),'launch receipt mismatch');
 return {req,warm:JSON.parse(warm),seed:JSON.parse(seed),
   inputSHA256:sha(input),seedSHA256:sha(seed),warmSHA256:sha(warm),minuteSHA256:sha(load('minute'))};
}

export function receipts(prior,current){
 const a=prior.req,b=current.req;
 assert.equal(a.balance,scratchArm);
 assert.equal(b.balance,id);
 assert(validateRefit(a)&&validateRefit(b));
 assert.equal(sha(encode(a)),'54108e815cfed7fa46d4ee7ce210993c511d442a106b1a0f921698d7dc2820dc');
 assert.deepEqual(b,{...a,balance:id,memory:{...a.memory,LARP_HEAP_GAP:'4096'}},'only the requested heap gap may differ');
 assert(b.cardTimes&&b.fsrTimes&&b.tracePreset==='gpu-groups'&&b.memory.LARP_CARD_TIMES==='1'&&b.memory.JJAM_GPU_SUMS==='1');
 assert(!Object.hasOwn(a.memory,'LARP_HEAP_GAP')&&!Object.hasOwn(b.memory,'LARP_GPU_TIMING'));
 assert.deepEqual(prior.seed,{slots:a.slots,digest:a.inputSha256,fullDigest:a.fullDigest});
 assert.deepEqual(current.seed,prior.seed);
 assert.equal(prior.warm.mode,scratchArm);
 assert.equal(prior.warm.snapshotSha256,a.snapshotSha256);
 assert.deepEqual(current.warm,{...prior.warm,mode:id});
}

// The heap report describes post-staging copy locations. Its 4096-byte
// bucket is present in both runs and cannot establish the requested gap.
export function heapReports(text,w){
 const lo=Date.parse(w.startUtc),hi=Date.parse(w.endUtc);
 const rows=[];
 for(const line of text.split(/\r?\n/)){
   if(!line.includes("the fed graphics heap's copies by where they lie"))continue;
   const utc=line.split(' ',1)[0],t=Date.parse(utc);
   assert(Number.isFinite(t),'invalid heap report time');
   if(t<=lo||t>=hi)continue;
   const prev=rows.at(-1)?.t??lo;
   assert(prev<t&&t-prev<2000,'missing or reordered 1-second heap report');
   rows.push({t,utc,...parseHeapLine(line)});
 }
 assert(rows.length>1&&hi-rows.at(-1).t<2000,'missing heap reports');
 const precedingEnd=rows.shift().utc;
 const mean=k=>round(rows.reduce((sum,r)=>sum+r[k],0)/rows.length);
 return {precedingEnd,firstReportUtc:rows[0].utc,lastReportUtc:rows.at(-1).utc,reports:rows.length,
   meanSendsPerFrame:mean('sends'),meanCopiesPerFrame:mean('copies'),mean65To4096PerFrame:mean('group'),
   mean65To4096KBPerFrame:mean('kb'),meanFurtherPerFrame:mean('far'),
   scope:'Equal-weight means of complete one-second reports within the minute. Post-staging distances do not count merges.'};
}

export function copyEvidence(text,gpu){
 assert.equal(sha(text),gpu.logSHA256,'different GPU and heap logs');
 assert(!/LARP_GPU_TIMING|\(timing run\)|timing run's waits past the timed commands/i.test(text));
 const {card,queues,window}=gpu;
 assert.equal(queues.compute.framesWithKinds,0,'unexpected compute queue');
 assert(queues.graphics.framesWithoutKinds===0&&queues.graphics.framesWithKinds===card.frames);
 assert(queues.graphics.perFrame.fsr>0&&card.missingMarks.reportsAbovePrintedZero===0);
 const {status,heapFeed,gaps}=scatterEvidence(text,gpu,false);
 assert.equal(status.evidence,'not-requested');
 const heap=heapReports(text,window);
 for(const key of ['reports','meanSendsPerFrame','meanCopiesPerFrame'])assert.equal(heap[key],heapFeed[key]);
 assert.equal(gaps.submissionWaitReports,card.reports,'incomplete wait reports');
 const copy=gaps.graphicsWaits.find(x=>x.name==='behind a wait for the copy queue');
 for(const row of [copy,gaps.betweenLists]){
   assert(row&&row.reports===card.reports&&row.framesListed===card.frames,'incomplete graphics wait coverage');
 }
 assert(gaps.copyMs>=gaps.lateMs&&gaps.lateMs>=0);
 return {reports:card.reports,frames:card.frames,precedingEnd:card.precedingEnd,lastReportUtc:card.lastReportUtc,
   heap:{...heap,meanBlocksPerFrame:heapFeed.meanBlocksPerFrame},
   betweenListsMs:gaps.betweenLists.printedContributionMsPerFrame,allSubmittedMs:gaps.allSubmittedMs,
   copyWaitMs:gaps.copyMs,lateMs:gaps.lateMs,earlierMs:gaps.earlierMs,copyWaitStretches:copy.listedStretchesPerFrame,
   copyQueueGpuMs:null,scope:'Graphics queue gaps behind a copy wait, frame-weighted over complete card reports. Late submissions are a subset. The copy queue itself has no timestamps.'};
}

export function measures({review:{window:w},metrics,gpu,refit,copy}){
 const g=gpu.queues.graphics.perFrame,h=copy.heap,r=refit.last,s=refit.fallback;
 return {fps:w.fps,low1Fps:w.low1Fps,meanMs:w.meanMs,p99ms:w.p99ms,maxMs:w.maxMs,over50:w.over50,over100:w.over100,
   gpu3dPct:metrics.gpu.meanPct,peakDedicatedBytes:metrics.peakDedicatedBytes,
   minHeadroomGiB:w.coveringIntervals.minHeadroomGiB,maxUsedGiB:w.coveringIntervals.maxUsedGiB,
   graphicsMs:g.total,drawMs:g.draw,computeMs:g.compute,fsrMs:g.fsr,layerMs:g.layer,otherMs:g.other,
   betweenListsMs:copy.betweenListsMs,allSubmittedMs:copy.allSubmittedMs,copyWaitMs:copy.copyWaitMs,
   lateMs:copy.lateMs,earlierMs:copy.earlierMs,copyWaitStretches:copy.copyWaitStretches,
   copiesPerFrame:h.meanCopiesPerFrame,sendsPerFrame:h.meanSendsPerFrame,blocksPerFrame:h.meanBlocksPerFrame,
   gap65To4096PerFrame:h.mean65To4096PerFrame,gap65To4096KBPerFrame:h.mean65To4096KBPerFrame,
   checked:r.checked,denied:r.denied,raced:r.raced,rebuilt:r.rebuilt,emitted:r.emitted,scratch:r.scratch,
   scratchShort:s.last.short,scratchEmitted:s.last.emitted,scratchBytes:s.last.bytes,
   scratchUnresolved:s.unresolved,scratchUnaccounted:s.unaccounted};
}
export function difference(before,after){
 assert.deepEqual(Object.keys(before),Object.keys(after));
 return Object.fromEntries(Object.entries(after).map(([k,v])=>{
   assert(Number.isFinite(v)&&Number.isFinite(before[k]),k);
   return [k,round(v-before[k])];
 }));
}

export async function audit(){
 const current=location(id),prior=location(scratchArm);
 const {req,run}=current,p=byEngine(req.sha256);
 assert.equal(p.mode,'refit46');
 assertObserverRoute(id,p.mode);
 const a=inputs(prior),b=inputs(current);
 receipts(a,b);
 const exit=JSON.parse(read(join(run,'exit.json')));
 assert(exit.code===0&&exit.signal===null,'normal exit required');
 // replay46 independently verifies the stage tree, binary, manifest and five pinned control receipts.
 const prev=await replay46();
 for(const key of ['inputSHA256','seedSHA256','warmSHA256','minuteSHA256'])assert.equal(a[key],prev.outcome[key]);
 assert.equal(sha(read(join(base,'bench-lmb-refit46/crates/larp-gpu/src/heapfeed.rs'))),sourceSHA256);
 const raw=read(join(run,'play.log.err')),log=raw.toString(),title=read(join(run,'play.log'));
 assert(Date.parse(log.split(' ',1)[0])>Date.parse(prev.outcome.exit.at),'overlapping or reused run');
 const quality=reflectionOnly(read(join(location('lmb-pad-42').run,'play.log')).toString(),title.toString());
 assert.deepEqual(quality,prev.outcome.quality);
 const display=buffers(log);
 assert(display.every(d=>d.width===3840&&d.height===2160));
 const review=await reviewMinute(id);
 assert.equal(review.exe,prev.review.exe);
 assert.equal(review.source,prev.review.source);
 assert.equal(review.save,prev.review.save);
 const {gpu,metrics}=summarize(review,raw,read(join(run,'frametimes.us')),read(join(lab,'memory-49.ndjson')),exit,p.mode);
 assert.equal(gpu.labelSHA256,prev.gpu.labelSHA256);
 const copy46=copyEvidence(read(join(prior.run,'play.log.err')).toString(),prev.gpu);
 const copy=copyEvidence(log,gpu);
 const refit=counts(log,review.window.coveringIntervals.through);
 refit.fallback=recovery(log,refit.snapshots);
 const scene=await scenes([scratchArm,id]);
 const c=scene.comparison;
 assert(c.sameExe&&c.sameSlotVersions&&c.sameInputDigest&&c.sameFullDigest);
 for(const [i,m] of [prev.metrics,metrics].entries()){
   assert.equal(scene.runs[i].logSHA256,m.logSHA256);
   assert.equal(scene.runs[i].framesSHA256,m.framesSHA256);
 }
 const from46=measures({...prev,refit:prev.outcome.refit,copy:copy46});
 const trial49=measures({review,metrics,gpu,refit,copy});
 const deltaFrom46=difference(from46,trial49);
 const details={...metrics,timings:gpu,copy,copy46};
 const outcome={id,exit,engine:p.engine,source:p.source,manifest:req.verified.manifest,
   reference46SHA256:sha(encode(prev.outcome)),metricsSHA256:sha(encode(details)),sceneSHA256:sha(encode(scene)),
   inputSHA256:b.inputSHA256,warmSHA256:b.warmSHA256,seedSHA256:b.seedSHA256,minuteSHA256:b.minuteSHA256,
   titleLogSHA256:sha(title),quality,display,window:review.window,packets:packetReview(log),refit,
   heapGap:{sourceSHA256,defaultBytes:2048,requestedBytes:4096,
     scope:'Requested setting only. The renderer can skip bridging in ineligible regions. No runtime gap value is printed.'},
   from46,trial49,deltaFrom46,gpu3dPct:trial49.gpu3dPct,graphicsMs:trial49.graphicsMs,
   matchedScene:c.matchedScene,
   scope:'49 minus 46. RT counters and OS peak dedicated memory span the run. Card reports and heap reports cover different subsets of the minute. Scene equivalence, causal speedup, image quality and PortWatch score are unverified.'};
 return {review,metrics:details,scene,outcome};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op),'expected write or verify');
 const results=await audit();
 const files=Object.entries(results).map(([k,data])=>[join(lab,k+'-49.json'),encode(data)]);
 for(const [file,data] of files)if(existsSync(file)||op==='verify')assert(read(file).equals(data),file);
 for(const [file,data] of files)if(op==='write'&&!existsSync(file))fresh(file,data);
 for(const [file,data] of files)assert(read(file).equals(data),file);
 const {window,trial49,deltaFrom46,matchedScene}=results.outcome;
 console.log(JSON.stringify({id,trial49,deltaFrom46,bothRatesMet:window.bothRatesMet,matchedScene}));
}
