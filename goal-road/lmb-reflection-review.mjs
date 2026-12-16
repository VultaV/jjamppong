// Offline only. Validate the closed trial and all prerequisites before publishing
// any result. Neither a partial minute nor a relabelled control is a comparison.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {reviewMinute} from './pilot-minute-review.mjs';
import {stats} from './pilot-pair.mjs';
import {tripleRepeat,tripleEngine,tripleSource,triplePackage,validateTriple} from './pilot-quality.mjs';
import {reflectionArm,reflectionRequest,afterIni} from './lmb-reflection43.mjs';
import {audit as auditTriple,buffers,packetReview} from './lmb-triple-review.mjs';
import {snapshot} from './lmb-qobserve-review.mjs';
import {fromLog} from './lmb-preset-evidence.mjs';
import {gpuUsage} from './lmb-anchor-metrics.mjs';
import {groups} from './lmb-gpu-review.mjs';

const lab=join(base,'reports/vram/lmb-reflection');
const control=join(base,'reports/vram/lmb-triple');
const encode=obj=>Buffer.from(JSON.stringify(obj,null,2)+'\n');
// The control's minute review was emitted by the Windows CLI with CRLF.
// Preserve those exact bytes in the review and both hash references.
const reviewBytes=obj=>Buffer.from(encode(obj).toString().replaceAll('\n','\r\n'));
const pin=(file,digest)=>{
 const raw=read(file);
 assert.equal(sha(raw),digest,file);
 return JSON.parse(raw);
};
const seedFor=req=>({slots:req.slots,digest:req.inputSha256,fullDigest:req.fullDigest});

// Use the pre-launch receipts. The title can update the working save on exit.
export function receipts(prior,current){
 const {req,seed,warm}=current;
 assert.equal(prior.req.balance,tripleRepeat);
 assert(validateTriple(prior.req)&&validateTriple(req));
 assert.deepEqual(req,{...prior.req,balance:reflectionArm,...reflectionRequest});
 assert.deepEqual(prior.seed,seedFor(prior.req));
 assert.deepEqual(seed,seedFor(req));
 assert.equal(prior.warm.mode,tripleRepeat);
 assert.equal(prior.warm.snapshotSha256,prior.req.snapshotSha256);
 assert.deepEqual(warm,{...prior.warm,mode:reflectionArm});
 return {request:sha(encode(req)),seed:sha(encode(seed)),warm:sha(encode(warm))};
}

function inputs({req,folder,arm,run}){
 const receipt=name=>read(join(folder,name+'-'+arm+'.json'));
 assert(receipt('input').equals(read(join(run,'request.json'))),'input and launch receipts differ');
 const seed=JSON.parse(receipt('seed')),warm=JSON.parse(receipt('warm'));
 for(const [name,value] of Object.entries({input:req,seed,warm}))
   assert(receipt(name).equals(encode(value)),'noncanonical '+name+' receipt');
 return {req,seed,warm};
}

export function reflectionOnly(before,after){
 const key='reflection_quality',low={number:0,label:'low'},high={number:2,label:'high'};
 const a=fromLog(before),b=fromLog(after);
 assert(!Object.hasOwn(a,key));
 assert.deepEqual(b,{...a,[key]:{prior:'low',value:'high'}},'unexpected startup overrides');
 const line=s=>s.split(/\r?\n/).find(l=>l.includes("the title's first settings apply: ours put in: "));
 assert.equal(line(after).replace("reflection_quality high (the title's low), ",''),line(before),
   'additional change in first settings apply');
 const old=snapshot(before,a),actual=snapshot(after,b);
 assert.equal(old.length,23);
 assert.deepEqual(old.find(row=>row.key===key),{key,before:low,after:low,override:false});
 assert.deepEqual(actual,old.map(row=>row.key===key?{key,before:low,after:high,override:true}:row),
   'only reflection_quality may differ');
 return actual;
}

export function summarize(review,raw,times,memory,exit,mode='triple'){
 assert(exit.code===0&&exit.signal===null,'normal exit required');
 assert.equal(review.logHash,sha(raw),'incomplete or changed log');
 assert.equal(review.anchors.mode,'Guard');
 const w=review.window;
 const {first,last,startUtc,endUtc,frames,fps}=w;
 assert(w.totalUs>=60000000&&w.targetFps===60&&w.minLow1Fps===50);
 const dt=times.toString().trimEnd().split(/\r?\n/).slice(first-2,last-1).map(Number);
 const sum=list=>list.reduce((a,b)=>a+b,0);
 assert(dt.length===frames&&dt.every(n=>Number.isSafeInteger(n)&&n>0)&&sum(dt)===w.totalUs);
 assert(w.totalUs-dt.at(-1)<60000000,'not the first complete minute');
 const worst=dt.map((us,i)=>({frame:first+i,us})).sort((a,b)=>b.us-a.us).slice(0,Math.ceil(frames/100));
 assert.deepEqual(worst,review.slowest.map(({frame,us})=>({frame,us})));
 assert.equal(worst.length,w.low1Count);
 assert.equal(sum(worst.map(r=>r.us)),w.low1Us);
 assert.equal(sha(dt.join('\n')+'\n'),w.traceHash);
 for(const [key,value] of Object.entries(stats(dt,60)))assert.equal(w[key],value,key);
 const text=raw.toString();
 const samples=memory.toString().trimEnd().split(/\r?\n/).map(row=>JSON.parse(row));
 assert(samples.every(s=>Number.isSafeInteger(s.dedicatedBytes)&&s.dedicatedBytes>=0));
 const utilization=gpuUsage(samples,w,text.split(' ',1)[0],exit.at,mode);
 const window={first,last,startUtc,endUtc,frames,fps},reviewSHA256=sha(mode==='triple'?reviewBytes(review):encode(review));
 const common={id:review.id,logSHA256:sha(raw),reviewSHA256,window};
 const metrics={...common,memorySHA256:sha(memory),framesSHA256:sha(times),gpu:utilization,
   peakDedicatedBytes:Math.max(...samples.map(s=>s.dedicatedBytes)),rt:review.anchors,
   tail:{count:w.low1Count,totalUs:w.low1Us,low1Fps:w.low1Fps,meanMs:w.low1Us/w.low1Count/1000}};
 const gpu={...common,exe:review.exe,labelSHA256:sha(read(join(import.meta.dirname,'lmb-pass-labels.json'))),
   ...groups(text,window)};
 assert.equal(gpu.card.missingMarks.reportsAbovePrintedZero,0,'incomplete GPU timestamps');
 assert(gpu.queues.graphics.perFrame.fsr>0&&gpu.queues.graphics.framesWithoutKinds===0);
 return {metrics,gpu};
}

export async function reference(){
 const prior=location(tripleRepeat);
 assert.equal(sha(read(join(prior.folder,'warm-pad-42.json'))),
   'd1da94bf1afc7f2d211f619d9c0f32a46d6a60f93a053d30d368907355db9a2e');
 assert.equal(sha(read(join(base,'reports/vram/lmb-qobserve/profiles/reflection_quality.ini'))),afterIni);
 assert.equal(sha(read(join(triplePackage,'files.json'))),prior.req.verified.manifest);
 assert.equal(sha(read(join(triplePackage,'Jjamppong.exe'))).toUpperCase(),tripleEngine);
 // Replays the control's stage, first settings, seven commands and timed interval.
 const baseline=pin(join(control,'outcome-42.json'),'77b10b1770c461cf0482329dd0455d926234dd43cf272e8b6eec6c83841203fb');
 assert.deepEqual(await auditTriple(tripleRepeat),baseline);
 const previousGpu=pin(join(control,'gpu-42.json'),'784cd5bf424c6b83c9c07e5ffc4f3858e9144519fd4d5c32f1f0edfc9f560273');
 assert.equal(previousGpu.logSHA256,baseline.sha.err);
 return {prior:inputs(prior),controlLog:read(join(prior.run,'play.log')).toString(),baseline,previousGpu};
}

export async function audit(){
 const current=location(reflectionArm);
 const {run,req,folder,arm}=current;
 const exit=JSON.parse(read(join(run,'exit.json')));
 assert(exit.code===0&&exit.signal===null,'normal exit required');
 const {prior,controlLog,baseline,previousGpu}=await reference();
 const hashes=receipts(prior,inputs(current));
 const log=read(join(run,'play.log')),raw=read(join(run,'play.log.err'));
 const quality=reflectionOnly(controlLog,log.toString());
 const descriptors=buffers(raw.toString());
 assert(descriptors.every(d=>d.width===3840&&d.height===2160));
 const packets=packetReview(raw.toString());
 const review=await reviewMinute(reflectionArm);
 assert(review.id===reflectionArm&&review.exe===tripleEngine&&review.source===tripleSource&&review.save===req.fullDigest);
 const {metrics,gpu}=summarize(review,raw,read(join(run,'frametimes.us')),read(join(lab,'memory-43.ndjson')),exit);
 assert.equal(gpu.labelSHA256,previousGpu.labelSHA256);
 const {fps,low1Fps,frames,seconds,meanMs,p99ms,maxMs,bothRatesMet}=review.window;
 const change=(a,b)=>Number((a-b).toFixed(6));
 const outcome={trial:reflectionArm,source:tripleSource,engine:tripleEngine,save:req.fullDigest,
   sha:{...hashes,ini:afterIni,log:sha(log),err:sha(raw),memory:metrics.memorySHA256,frames:metrics.framesSHA256,
     minute:sha(read(join(folder,'minute-'+arm+'.json'))),checks:sha(read(join(folder,'check-'+arm+'.jsonl'))),
     review:metrics.reviewSHA256,metrics:sha(encode(metrics)),gpu:sha(encode(gpu))},
   descriptors,packets,exit,completed:true,quality,peakDedicatedBytes:metrics.peakDedicatedBytes,
   window:{fps,low1Fps,frames,seconds,meanMs,p99ms,maxMs,bothRatesMet},
   control:tripleRepeat,deltaFrom42:{fps:change(fps,baseline.window.fps),low1Fps:change(low1Fps,baseline.window.low1Fps),
     p99ms:change(p99ms,baseline.window.p99ms),
     graphicsMs:change(gpu.queues.graphics.perFrame.total,previousGpu.queues.graphics.perFrame.total)},
   scope:'Single parked camera minute per run. GPU averages use complete reports only. Startup values do not establish visual equivalence or a fix for water artifacts.'};
 return {review,metrics,gpu,outcome};
}

if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const results=await audit();
 const files=Object.entries(results).map(([name,value])=>[join(lab,name+'-43.json'),name==='review'?reviewBytes(value):encode(value)]);
 if(op==='write'){
   assert(files.every(([path])=>!existsSync(path)),'report already exists');
   for(const [path,raw] of files)fresh(path,raw);
 }
 for(const [path,raw] of files)assert(read(path).equals(raw),'report mismatch '+path);
 const {outcome,gpu,metrics}=results;
 console.log(JSON.stringify({window:outcome.window,deltaFrom42:outcome.deltaFrom42,gpuFrames:gpu.card.frames,
   graphics:gpu.queues.graphics.perFrame,gpu3dPct:metrics.gpu.meanPct},null,2));
}
