// Reproduce both closed native controls before comparing the native scratch build.
// Offline only. No launch, pad input, new capture, or mutation of control files.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {stage} from './water-stage.mjs';
import {ini} from './native-check.mjs';
import * as quality from './pilot-quality.mjs';
import {location} from './pilot-review.mjs';
import {reviewMinute,nativeMinuteProof} from './pilot-minute-review.mjs';
import {metrics as replayMetrics,gpuUsage} from './lmb-anchor-metrics.mjs';
import {audit as scenes,phases} from './bogdy-scene.mjs';
import {fromLog} from './lmb-preset-evidence.mjs';
import {snapshot} from './lmb-qobserve-review.mjs';
import {buffers,packetReview} from './lmb-triple-review.mjs';
import {counts,recovery} from './lmb-refit-review.mjs';
import {unprofiled} from './lmb-unprofiled47-review.mjs';

const root=join(base,'reports/vram'),lab=join(root,'lmb-native48'),id='lmb-pad-48';
const encode=data=>Buffer.from(JSON.stringify(data,null,2)+'\n');
const controls={
 19:{dir:'lmb-native',input:'ba969e619adade08e5d63104db3d4558ad019acb089e30731660307631b48006',
   title:'ae4ce863d450741a123d28f489d19e1ae7f5df59775bce4aa0f7cc37dcdb22c7',
   review:'0a017104c2cdec0dcaa00f49748027826d1803fa1c195ba309cb073470356d4b',
   metrics:'fe0becd268fbe0e56bc276aa9895877861d22c710a1fc458d285325d0d92349d'},
 32:{dir:'lmb-native-profile',input:'8625613a7b3a7d4710d2f4c5e528cbb290d230218f041ddd6c2e5f7cbce2a35d',
   title:'3ac47cf32c65092324ea77d16052adb97b67feaf869fd6837efd95c7ecf579d4',
   review:'f8d55251a2520e40bde811965e43dcbec1abe6e889beb994df5a19873a06e8c7',
   metrics:'b0ba07031d788ddf1d5d4c746f3962f4983b474abaa2c39930f5113009d9291c'}
};
const pinned=(path,digest)=>{
 const data=read(path);
 assert.equal(sha(data),digest,path);
 return data;
};
const priorInput=JSON.parse(pinned(join(root,'lmb-pilot/input-pad-19.json'),controls[19].input));
const controlWarm=JSON.parse(pinned(join(root,'lmb-pilot/warm-pad-32.json'),'8b47eeb9f710999729eacdf80de0e3aed999a3c5aeaee6e5518e4818cf2f819a'));
const manifest=engine=>sha(encode({...JSON.parse(pinned(join(quality.nativePackage,'files.json'),priorInput.verified.manifest)),
 'Jjamppong.exe':engine}));
const firstApply=log=>{
 const lines=log.split(/\r?\n/).filter(l=>l.includes("the title's first settings apply:"));
 assert.equal(lines.length,1);
 return lines[0];
};

export function receipts({req,warm,seed}){
 assert.deepEqual(warm,{...controlWarm,mode:req.balance});
 assert.equal(warm.snapshotSha256,req.snapshotSha256);
 assert.deepEqual(seed,{slots:priorInput.slots,digest:priorInput.inputSha256,fullDigest:priorInput.fullDigest});
 assert.equal(req.nativeIniSha256,sha(ini));
 if(req.balance==='lmb-pad-19'||req.balance==='lmb-pad-32'){
   assert.equal(sha(encode(req)),controls[req.balance.slice(-2)].input);
   return;
 }
 assert.equal(req.balance,id);
 const {native48Engine:engine,native48Source:source}=quality;
 assert.match(engine,/^[A-F0-9]{64}$/);
 assert.equal(source,'8cd3b03d0af50e4ab67bd49b6f61d127a33064cf7be1e2c41e71d10d8c2f20c0');
 assert(quality.validateNative48(req));
 assert.deepEqual(req,{...priorInput,balance:id,sha256:engine,
   verified:{...priorInput.verified,source,engine,manifest:manifest(engine)},
   memory:{...priorInput.memory,JJAM_RT_REFIT_READY:'1',JJAM_RT_REFIT_SCRATCH:'1'}},'native control drift');
}
function inputs({run,req,folder,arm}){
 const load=k=>read(join(folder,k+'-'+arm+'.json'));
 const input=load('input'),warm=load('warm'),seed=load('seed');
 assert(input.equals(read(join(run,'request.json')))&&input.equals(encode(req)),'launch receipt mismatch');
 receipts({req,warm:JSON.parse(warm),seed:JSON.parse(seed)});
 const exit=JSON.parse(read(join(run,'exit.json')));
 assert(exit.code===0&&exit.signal===null,'normal exit required');
 return {exit,inputSHA256:sha(input),seedSHA256:sha(seed),warmSHA256:sha(warm),minuteSHA256:sha(load('minute'))};
}
export async function reference(n){
 assert([19,32].includes(n));
 const c=controls[n],dir=join(root,c.dir);
 const item=location('lmb-pad-'+n),{run,req}=item;
 const proof=inputs(item);
 assert.equal(proof.inputSHA256,c.input);
 const title=pinned(join(run,'play.log'),c.title).toString();
 const review=JSON.parse(pinned(join(dir,'review-'+n+'.json'),c.review));
 const metrics=JSON.parse(pinned(join(dir,'metrics-'+n+'.json'),c.metrics));
 // Replays reviewMinute, OS samples and nativeProfileProof including raw GPU groups for #32.
 assert.deepEqual(await replayMetrics(String(n)),metrics);
 assert.equal(review.save,priorInput.fullDigest);
 assert.equal(review.exe,req.sha256);
 assert.equal(review.logHash,metrics.logSHA256);
 const log=read(join(run,'play.log.err')).toString();
 assert.deepEqual(review.native,nativeMinuteProof(req,log,review.window));
 if(n===19)unprofiled(log);
 else assert.equal(metrics.nativeProfile.requestSHA256,c.input);
 return {review,metrics,first:firstApply(title),proof};
}

export function settings(control,log){
 assert.equal(firstApply(log),control,'changed native startup overrides');
 const overrides=fromLog(log);
 assert.equal(overrides.scaling_mode.value,'1/1');
 assert.equal(overrides.frame_rate.value,'30');
 const rows=snapshot(log,overrides);
 assert.equal(rows.length,23);
 return {overrides,rows,scope:'Controls record the first settings line only. The full 23-option snapshot belongs to trial 48.'};
}
export function minute(req,review,raw,times){
 assert.equal(review.logHash,sha(raw),'log changed');
 assert.equal(review.id,req.balance);
 assert.equal(review.exe,req.sha256);
 assert.equal(review.source,req.verified.source);
 assert.equal(review.save,req.fullDigest);
 assert.equal(review.anchors.mode,'Guard');
 const w=review.window,log=raw.toString();
 unprofiled(log);
 assert.equal(review.dispatches,0);
 const native=nativeMinuteProof(req,log,w);
 assert.deepEqual(review.native,native);
 assert(native.pages===32768&&native.rtTier==='1.1'&&native.samplesByFrameThird.length===3);
 for(const key of ['presentSamples','matchedMrt'])
   assert.equal(review[key],native.samplesByFrameThird.reduce((a,b)=>a+b[key],0));
 assert(w.targetFps===30&&w.minLow1Fps===25&&w.totalUs>=60000000);
 const lines=times.toString().split(/\r?\n/);
 assert.equal(lines.pop(),'','truncated frame trace');
 const values=lines.map(x=>{assert(/^[1-9]\d*$/.test(x)&&+x<=0xffffffff);return +x});
 // phases rechecks the first complete minute, both 10-frame inputs, integer
 // interval totals, local FPS floors and SHA256 of the exact frame sequence.
 phases(review,values);
 const dt=values.slice(w.first-2,w.last-1);
 const worst=dt.map((us,i)=>({frame:w.first+i,us})).sort((a,b)=>b.us-a.us).slice(0,Math.ceil(dt.length/100));
 assert.deepEqual(worst,review.slowest.map(({frame,us})=>({frame,us})));
 return {count:w.low1Count,totalUs:w.low1Us,low1Fps:w.low1Fps,meanMs:w.low1Us/w.low1Count/1000};
}
export function memoryStats(memory,w,startUtc,exitUtc){
 const samples=memory.toString().trimEnd().split(/\r?\n/).map(s=>JSON.parse(s));
 const gpu=gpuUsage(samples,w,startUtc,exitUtc,'native48');
 const fields=['dedicatedBytes','sharedBytes','residentBytes','privateBytes','systemCommitRemainingBytes'];
 for(const s of samples)for(const key of fields)assert(Number.isSafeInteger(s[key])&&s[key]>=0,key);
 const within=samples.filter(s=>Date.parse(s.beginUtc)>=Date.parse(w.startUtc)&&Date.parse(s.endUtc)<=Date.parse(w.endUtc));
 assert(within.length,'no in-window memory samples');
 const peak=k=>Math.max(...within.map(s=>s[k]));
 return {gpu,memorySHA256:sha(memory),peakDedicatedBytes:Math.max(...samples.map(s=>s.dedicatedBytes)),
   inWindow:{samples:within.length,peakDedicatedBytes:peak('dedicatedBytes'),peakSharedBytes:peak('sharedBytes'),
     peakResidentBytes:peak('residentBytes'),peakPrivateBytes:peak('privateBytes'),
     minCommitRemainingBytes:Math.min(...within.map(s=>s.systemCommitRemainingBytes))}};
}
function rates({review:{window:w},metrics}){
 return {fps:w.fps,low1Fps:w.low1Fps,meanMs:w.meanMs,p99ms:w.p99ms,maxMs:w.maxMs,gpu3dPct:metrics.gpu.meanPct,
   minHeadroomGiB:w.coveringIntervals.minHeadroomGiB,maxUsedGiB:w.coveringIntervals.maxUsedGiB};
}
function difference(a,b){
 return Object.fromEntries(Object.entries(rates(a)).map(([key,x])=>{
   const y=rates(b)[key];
   assert(Number.isFinite(x)&&Number.isFinite(y));
   return [key,+(x-y).toFixed(6)];
 }));
}
export async function audit(){
 const item=location(id),{req,run}=item,proof=inputs(item);
 const p=quality.byEngine(req.sha256);
 assert(p.mode==='native48'&&p.stage==='native48'&&p.runtime===join(base,'play-lmb-native48'));
 const src=stage(false,p.stage);
 assert.equal(src.output,req.verified.source);
 assert.equal(src.origin,quality.scratchSource);
 const baselineStage=JSON.parse(pinned(join(root,'lmb-native-profile/stage.json'),'208b77ead4e0a8451e13c69ac9244759a4e56f45089a8a4634261dae78e0f0e7'));
 assert.deepEqual(src.changed,baselineStage.changed,'changed native guard patch');
 assert.equal(sha(read(join(p.runtime,'Jjamppong.exe'))).toUpperCase(),req.sha256);
 pinned(join(p.runtime,'files.json'),req.verified.manifest);
 pinned(join(p.runtime,'ultrawide/uw-options.ini'),req.nativeIniSha256);
 const raw=read(join(run,'play.log.err')),times=read(join(run,'frametimes.us')),log=raw.toString();
 const title=read(join(run,'play.log'));
 const display=buffers(log);
 assert(display.every(d=>d.width===3840&&d.height===2160));
 const review=await reviewMinute(id),w=review.window;
 const tail=minute(req,review,raw,times);
 const refit=counts(log,w.coveringIntervals.through);
 refit.fallback=recovery(log,refit.snapshots);
 const startUtc=log.split(' ',1)[0];
 const metrics={id,reviewSHA256:sha(encode(review)),logSHA256:sha(raw),framesSHA256:sha(times),
   window:{first:w.first,last:w.last,startUtc:w.startUtc,endUtc:w.endUtc,frames:w.frames,fps:w.fps},rt:review.anchors,tail,
   ...memoryStats(read(join(lab,'memory-48.ndjson')),w,startUtc,proof.exit.at)};
 const b=await reference(32),a=await reference(19);
 assert(Date.parse(startUtc)>Date.parse(b.proof.exit.at));
 assert.equal(a.first,b.first);
 const applied=settings(b.first,title.toString());
 const scene=await scenes([b.review.id,id]);
 const c=scene.comparison;
 assert(!c.sameExe&&c.sameSlotVersions&&c.sameInputDigest&&c.sameFullDigest);
 for(const [i,m] of [b.metrics,metrics].entries()){
   assert.equal(scene.runs[i].framesSHA256,m.framesSHA256);
   assert.equal(scene.runs[i].logSHA256,m.logSHA256);
 }
 const outcome={id,...proof,engine:p.engine,source:p.source,manifest:req.verified.manifest,nativeIniSHA256:req.nativeIniSha256,
   titleLogSHA256:sha(title),metricsSHA256:sha(encode(metrics)),sceneSHA256:sha(encode(scene)),controls,
   display,quality:applied,native:review.native,window:w,gpu3dPct:metrics.gpu.meanPct,detailedGpuTiming:false,graphicsMs:null,
   packets:packetReview(log),refit,from32:rates(b),deltaFrom32:difference({review,metrics},b),
   from19:rates(a),deltaFrom19:difference({review,metrics},a),matchedScene:c.matchedScene,
   scope:'48 minus each earlier native run. Trial 32 used GPU timers. 19 was unprofiled. Only 32 and 48 have paired scene diagnostics here. No causal speedup, PS5 Pro parity or PortWatch score established.'};
 return {review,metrics,scene,outcome};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op),'expected write or verify');
 const results=await audit();
 const files=Object.entries(results).map(([k,data])=>[join(lab,k+'-48.json'),encode(data)]);
 for(const [file,data] of files)if(existsSync(file)||op==='verify')assert(read(file).equals(data),file);
 for(const [file,data] of files)if(op==='write'&&!existsSync(file))fresh(file,data);
 for(const [file,data] of files)assert(read(file).equals(data),file);
 const {window,refit,deltaFrom32,deltaFrom19,gpu3dPct,matchedScene}=results.outcome;
 console.log(JSON.stringify({id,fps:window.fps,low1Fps:window.low1Fps,bothRatesMet:window.bothRatesMet,
   gpu3dPct,deltaFrom32,deltaFrom19,matchedScene,last:refit.last,scratch:refit.fallback.last}));
}
