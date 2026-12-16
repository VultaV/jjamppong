// Closed-trial comparison. No launch, controller input, or report writes on import.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {reviewMinute} from './pilot-minute-review.mjs';
import {stats} from './pilot-pair.mjs';
import {scratchArm,unprofiledArm as id,validateRefit,byEngine,assertObserverRoute} from './pilot-quality.mjs';
import {buffers,packetReview} from './lmb-triple-review.mjs';
import {reflectionOnly} from './lmb-reflection-review.mjs';
import {audit as auditRefit,counts,recovery} from './lmb-refit-review.mjs';
import {audit as scenes} from './bogdy-scene.mjs';
import {gpuUsage} from './lmb-anchor-metrics.mjs';

const root=join(base,'reports/vram'),lab=join(root,'lmb-unprofiled47');
const encode=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const pins={
 review:'797d563befe1d06455956f2a149a6f955709f3cadaa398751670bc46002dd42b',
 metrics:'b0579391c84ad5320b884d389ea0de5cce67b405cb418e6105cc98078dcfaa40',
 gpu:'1f81eade403a55764bb94d22a8cf91f97f982147eabbf238e01978029300b9ba',
 scene:'e8841d07c7b10f387ebe69541243556dd17e747ff998929d95bee31efd76347f',
 outcome:'c3e76a84e0c28ce90e39213bd47cb51c70c31be06481c921c9a247fcc9648879'
};

export async function reference(){
 // Repeat the stage, binary, settings, controller and raw-log audit, including GPU groups.
 const results=await auditRefit(46);
 for(const [name,digest] of Object.entries(pins)){
   const raw=read(join(root,'lmb-refit46',name+'-46.json'));
   assert.equal(sha(raw),digest,'changed trial 46 '+name);
   assert(raw.equals(encode(results[name])),'non-reproducible trial 46 '+name);
 }
 return results;
}
function inputs({folder,arm,run,req}){
 const load=k=>read(join(folder,k+'-'+arm+'.json'));
 const input=load('input'),seed=load('seed'),warm=load('warm');
 assert(input.equals(read(join(run,'request.json'))),'request bytes changed');
 assert.deepEqual(req,JSON.parse(input));
 return {req,warm:JSON.parse(warm),seed:JSON.parse(seed),
   inputSHA256:sha(input),seedSHA256:sha(seed),warmSHA256:sha(warm),minuteSHA256:sha(load('minute'))};
}
export function receipts(prior,current){
 assert.equal(prior.req.balance,scratchArm);
 assert.equal(current.req.balance,id);
 assert(validateRefit(prior.req)&&validateRefit(current.req));
 const {tracePreset,memory,...rest}=prior.req;
 const {JJAM_GPU_SUMS,...env}=memory;
 assert(tracePreset==='gpu-groups'&&JJAM_GPU_SUMS==='1'&&env.LARP_CARD_TIMES==='1');
 assert.deepEqual(current.req,{...rest,balance:id,cardTimes:false,fsrTimes:false,memory:{...env,LARP_CARD_TIMES:'0'}});
 assert.equal(prior.warm.mode,scratchArm);
 assert.equal(prior.warm.snapshotSha256,prior.req.snapshotSha256);
 assert.deepEqual(current.warm,{...prior.warm,mode:id});
 assert.deepEqual(prior.seed,{slots:prior.req.slots,digest:prior.req.inputSha256,fullDigest:prior.req.fullDigest});
 assert.deepEqual(current.seed,prior.seed);
}

// The water interval "timed" flag is for CPU hitch accounting and stays on.
// LARP_GPU_TIMING checks variable presence even with value 0. Reject its
// diagnostic lines as well as per-queue summaries anywhere in the session.
export function unprofiled(log){
 assert(log.length>0);
 assert(!/LARP_GPU_TIMING|JJAM_GPU_SUMS|LARP_CARD_TIMES|larp_gpu::(?:jjam_sums|cardzones):|Jjamppong GPU sums|\(timing run\)|timing run's waits past the timed commands|slow list command,/i.test(log),
   'unexpected detailed GPU timing evidence');
}
export function summarize(review,raw,times,memory,exit){
 assert(exit.code===0&&exit.signal===null,'normal exit required');
 assert.equal(review.id,id);
 assert.equal(review.logHash,sha(raw),'changed log');
 assert.equal(review.anchors.mode,'Guard');
 assert(review.presentSamples>0&&review.matchedMrt>0&&review.dispatches>=2);
 const log=raw.toString();
 unprofiled(log);
 const w=review.window,{first,last,startUtc,endUtc,frames,fps}=w;
 assert(w.targetFps===60&&w.minLow1Fps===50&&w.totalUs>=60000000&&first>=2&&last-first+1===frames);
 const lines=times.toString().split(/\r?\n/);
 assert.equal(lines.pop(),'','truncated frame trace');
 const dt=lines.slice(first-2,last-1).map(s=>{assert(/^[1-9]\d*$/.test(s));return Number(s)});
 assert(dt.length===frames&&w.totalUs-dt.at(-1)<60000000,'not the first complete minute');
 for(const [key,value] of Object.entries(stats(dt,60)))assert.equal(w[key],value,key);
 assert.equal(sha(dt.join('\n')+'\n'),w.traceHash);
 const worst=dt.map((us,i)=>({frame:first+i,us})).sort((a,b)=>b.us-a.us).slice(0,Math.ceil(frames/100));
 assert.deepEqual(worst,review.slowest.map(({frame,us})=>({frame,us})));
 const samples=memory.toString().trimEnd().split(/\r?\n/).map(row=>JSON.parse(row));
 const gpu=gpuUsage(samples,w,log.split(' ',1)[0],exit.at,'refit46');
 const fields=['dedicatedBytes','sharedBytes','residentBytes','privateBytes','systemAvailableBytes','systemCommitRemainingBytes'];
 for(const s of samples)for(const k of fields)assert(Number.isSafeInteger(s[k])&&s[k]>=0,k);
 // Memory is point-sampled, unlike the time-weighted Windows engine counter.
 const within=samples.filter(s=>Date.parse(s.beginUtc)>=Date.parse(startUtc)&&Date.parse(s.endUtc)<=Date.parse(endUtc));
 assert(within.length,'no memory observations inside minute');
 const peak=k=>Math.max(...within.map(s=>s[k]));
 const min=k=>Math.min(...within.map(s=>s[k]));
 return {id,logSHA256:review.logHash,reviewSHA256:sha(encode(review)),framesSHA256:sha(times),memorySHA256:sha(memory),
   window:{first,last,startUtc,endUtc,frames,fps},gpu,rt:review.anchors,
   peakDedicatedBytes:Math.max(...samples.map(s=>s.dedicatedBytes)),
   inWindow:{samples:within.length,peakDedicatedBytes:peak('dedicatedBytes'),peakSharedBytes:peak('sharedBytes'),
     peakResidentBytes:peak('residentBytes'),peakPrivateBytes:peak('privateBytes'),
     minSystemAvailableBytes:min('systemAvailableBytes'),minCommitRemainingBytes:min('systemCommitRemainingBytes')},
   tail:{count:w.low1Count,totalUs:w.low1Us,low1Fps:w.low1Fps,meanMs:w.low1Us/w.low1Count/1000}};
}
function measures(outcome,metrics){
 const w=outcome.window,r=outcome.refit;
 return {fps:w.fps,low1Fps:w.low1Fps,meanMs:w.meanMs,p99ms:w.p99ms,maxMs:w.maxMs,
   gpu3dPct:metrics.gpu.meanPct,peakDedicatedBytes:metrics.peakDedicatedBytes,
   minHeadroomGiB:w.coveringIntervals.minHeadroomGiB,maxUsedGiB:w.coveringIntervals.maxUsedGiB,
   checked:r.last.checked,denied:r.last.denied,emitted:r.last.emitted,scratchEmitted:r.fallback.last.emitted,
   scratchUnresolved:r.fallback.unresolved,scratchUnaccounted:r.fallback.unaccounted};
}
export async function audit(){
 const current=location(id),prior=location(scratchArm);
 const {run,req}=current,p=byEngine(req.sha256);
 assert.equal(p.mode,'refit46');
 assertObserverRoute(id,p.mode);
 const a=inputs(prior),b=inputs(current);
 receipts(a,b);
 const exit=JSON.parse(read(join(run,'exit.json')));
 assert(exit.code===0&&exit.signal===null);
 const raw=read(join(run,'play.log.err')),log=raw.toString(),title=read(join(run,'play.log'));
 unprofiled(log);
 const prev=await reference();
 for(const key of ['inputSHA256','seedSHA256','warmSHA256','minuteSHA256'])assert.equal(a[key],prev.outcome[key]);
 assert.equal(p.engine,prev.outcome.engine);
 assert.equal(p.source,prev.outcome.source);
 assert.equal(req.verified.manifest,prev.outcome.manifest);
 assert(Date.parse(log.split(' ',1)[0])>Date.parse(prev.outcome.exit.at),'overlapping or reused run');
 const quality=reflectionOnly(read(join(location('lmb-pad-42').run,'play.log')).toString(),title.toString());
 assert.deepEqual(quality,prev.outcome.quality);
 const display=buffers(log);
 assert(display.every(d=>d.width===3840&&d.height===2160));
 const review=await reviewMinute(id);
 assert.equal(review.exe,p.engine);
 assert.equal(review.source,p.source);
 assert.equal(review.save,prev.review.save);
 const metrics=summarize(review,raw,read(join(run,'frametimes.us')),read(join(lab,'memory-47.ndjson')),exit);
 const refit=counts(log,review.window.coveringIntervals.through);
 refit.fallback=recovery(log,refit.snapshots);
 const scene=await scenes([scratchArm,id]);
 const c=scene.comparison;
 assert(c.sameExe&&c.sameSlotVersions&&c.sameInputDigest&&c.sameFullDigest);
 for(const [i,record] of [prev.metrics,metrics].entries()){
   assert.equal(scene.runs[i].framesSHA256,record.framesSHA256);
   assert.equal(scene.runs[i].logSHA256,record.logSHA256);
 }
 const from46=measures(prev.outcome,prev.metrics),now=measures({window:review.window,refit},metrics);
 const deltaFrom46=Object.fromEntries(Object.entries(now).map(([key,n])=>{
   assert(Number.isFinite(n)&&Number.isFinite(from46[key]),key);
   return [key,+(n-from46[key]).toFixed(6)];
 }));
 const outcome={id,exit,display,quality,engine:p.engine,source:p.source,manifest:req.verified.manifest,
   titleLogSHA256:sha(title),inputSHA256:b.inputSHA256,seedSHA256:b.seedSHA256,warmSHA256:b.warmSHA256,
   minuteSHA256:b.minuteSHA256,metricsSHA256:sha(encode(metrics)),sceneSHA256:sha(encode(scene)),
   reference46:pins,packets:packetReview(log),window:review.window,gpu3dPct:metrics.gpu.meanPct,
   detailedGpuTiming:false,graphicsMs:null,refit,from46,deltaFrom46,matchedScene:c.matchedScene,
   scope:'47 minus 46. OS peak dedicated bytes and RT counters span each run. No GPU pass timings for 47. Scene equivalence, causal speedup, image quality and PortWatch score are unverified.'};
 return {review,metrics,scene,outcome};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op),'expected write or verify');
 const results=await audit();
 const files=Object.entries(results).map(([k,data])=>[join(lab,k+'-47.json'),encode(data)]);
 for(const [file,data] of files)if(existsSync(file)||op==='verify')assert(read(file).equals(data),file);
 for(const [file,data] of files)if(op==='write'&&!existsSync(file))fresh(file,data);
 const {window,refit,deltaFrom46,gpu3dPct,matchedScene}=results.outcome;
 console.log(JSON.stringify({id,fps:window.fps,low1Fps:window.low1Fps,bothRatesMet:window.bothRatesMet,
   gpu3dPct,deltaFrom46,matchedScene,last:refit.last,scratch:refit.fallback.last}));
}
