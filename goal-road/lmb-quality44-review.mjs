// Closed-run comparison. Leave the game, pilot inputs and source evidence untouched.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {reviewMinute} from './pilot-minute-review.mjs';
import {tripleRepeat,tripleEngine,tripleSource,validateTriple} from './pilot-quality.mjs';
import {quality44Arm,quality44Request,quality44Ini} from './lmb-quality44.mjs';
import {reference,summarize} from './lmb-reflection-review.mjs';
import {buffers,packetReview} from './lmb-triple-review.mjs';
import {snapshot} from './lmb-qobserve-review.mjs';
import {fromLog} from './lmb-preset-evidence.mjs';

const lab=join(base,'reports/vram/lmb-quality44');
const encode=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const changes={
 reflection_quality:{prior:'low',value:'high'},
 global_illumination_quality:{prior:'medium',value:'high'},
 lighting_quality:{prior:'medium',value:'high'},
 bvh_quality:{prior:'high',value:'ultra'},
 directional_screen_space_shadow_quality:{prior:'0',value:'2'}
};

// Both observation paths must agree: the list of overrides and the values
// actually read back from the title's settings block on its first apply.
export function fiveSettings(before,after){
 const old=fromLog(before),next=fromLog(after);
 assert.deepEqual(next,{...old,...changes},'unexpected startup overrides');
 const overrides=s=>s.split(/\r?\n/).find(l=>l.includes("the title's first settings apply: ours put in: ")).split(', ');
 const rest=overrides(after);
 const rows=snapshot(before,old);
 assert.equal(rows.length,23);
 for(const [key,{prior,value}] of Object.entries(changes)){
   assert(!Object.hasOwn(old,key),'the control already overrides '+key);
   const index=rest.indexOf(key+' '+value+" (the title's "+prior+')');
   assert(index>=0,'missing startup setting '+key);
   rest.splice(index,1);
 }
 assert.deepEqual(rest,overrides(before),'additional startup changes');
 const result=snapshot(after,next);
 const expected=rows.map(row=>{
   if(!Object.hasOwn(changes,row.key))return row;
   const {prior,value}=changes[row.key];
   assert.equal(row.before.label,prior,row.key);
   assert.equal(row.override,false);
   const number=value==='2'?2:['low','medium','high','ultra'].indexOf(value);
   return {...row,after:{number,label:value},override:true};
 });
 assert.deepEqual(result,expected,'the five changes or the other 18 settings differ');
 return result;
}

const seedFor=req=>({slots:req.slots,digest:req.inputSha256,fullDigest:req.fullDigest});
export function checkInputs(prior,{req,seed,warm}){
 assert.equal(quality44Arm,'lmb-pad-44');
 assert.equal(prior.req.balance,tripleRepeat);
 assert(validateTriple(prior.req)&&validateTriple(req));
 assert.deepEqual(req,{...prior.req,balance:quality44Arm,...quality44Request});
 assert.equal(req.qualityIni,quality44Ini);
 assert.deepEqual(prior.seed,seedFor(prior.req));
 assert.deepEqual(seed,seedFor(req));
 assert.equal(prior.warm.mode,tripleRepeat);
 assert.equal(prior.warm.snapshotSha256,prior.req.snapshotSha256);
 assert.deepEqual(warm,{...prior.warm,mode:quality44Arm});
 return {request:sha(encode(req)),seed:sha(encode(seed)),warm:sha(encode(warm)),ini:quality44Ini};
}
function inputs({req,folder,arm,run}){
 const receipt=key=>read(join(folder,key+'-'+arm+'.json'));
 const seed=JSON.parse(receipt('seed')),warm=JSON.parse(receipt('warm'));
 assert(receipt('input').equals(read(join(run,'request.json'))),'pilot request differs from launch');
 for(const [key,value] of Object.entries({input:req,seed,warm}))
   assert(receipt(key).equals(encode(value)),'noncanonical '+key+' receipt');
 return {req,seed,warm};
}

// Per-family sums cover only listed shaders. Never impute zero for a missing family.
export function compare42(baseline,previousGpu,window,gpu,peak){
 assert.equal(baseline.trial,tripleRepeat);
 assert.equal(previousGpu.id,tripleRepeat);
 assert.equal(previousGpu.logSHA256,baseline.sha.err);
 assert.equal(gpu.labelSHA256,previousGpu.labelSHA256);
 const current=gpu.queues.graphics,prior=previousGpu.queues.graphics;
 const delta=(a,b)=>{
   assert(Number.isFinite(a)&&Number.isFinite(b));
   return Number((a-b).toFixed(6));
 };
 const family=(key)=>{
   const a=current.listedFamilyMsPerFrame[key],b=prior.listedFamilyMsPerFrame[key];
   return [key,a===undefined||b===undefined?null:delta(a,b)];
 };
 return {
   fps:delta(window.fps,baseline.window.fps),low1Fps:delta(window.low1Fps,baseline.window.low1Fps),
   p99ms:delta(window.p99ms,baseline.window.p99ms),maxMs:delta(window.maxMs,baseline.window.maxMs),
   peakDedicatedBytes:delta(peak,baseline.peakDedicatedBytes),
   graphicsMs:delta(current.perFrame.total,prior.perFrame.total),
   computeOnGraphicsMs:delta(current.perFrame.compute,prior.perFrame.compute),
   listedFamilyMsPerFrame:Object.fromEntries(['reflection','gi','lighting','rt','shadow'].map(family))
 };
}

export async function audit(){
 const current=location(quality44Arm);
 const {run,req,folder,arm}=current;
 const exit=JSON.parse(read(join(run,'exit.json')));
 assert(exit.code===0&&exit.signal===null,'normal exit required');
 const {prior,controlLog,baseline,previousGpu}=await reference();
 const hashes=checkInputs(prior,inputs(current));
 const log=read(join(run,'play.log')),raw=read(join(run,'play.log.err'));
 const quality=fiveSettings(controlLog,log.toString());
 const descriptors=buffers(raw.toString()),packets=packetReview(raw.toString());
 assert(descriptors.every(d=>d.width===3840&&d.height===2160));
 const review=await reviewMinute(quality44Arm);
 assert(review.id===quality44Arm&&review.exe===tripleEngine&&review.source===tripleSource&&review.save===req.fullDigest);
 const {metrics,gpu}=summarize(review,raw,read(join(run,'frametimes.us')),read(join(lab,'memory-44.ndjson')),exit);
 const {fps,low1Fps,frames,seconds,meanMs,p99ms,maxMs,bothRatesMet}=review.window;
 const {peakDedicatedBytes}=metrics;
 const outcome={
   trial:quality44Arm,source:tripleSource,engine:tripleEngine,save:req.fullDigest,
   sha:{...hashes,log:sha(log),err:sha(raw),memory:metrics.memorySHA256,frames:metrics.framesSHA256,
     minute:sha(read(join(folder,'minute-'+arm+'.json'))),checks:sha(read(join(folder,'check-'+arm+'.jsonl'))),
     review:metrics.reviewSHA256,metrics:sha(encode(metrics)),gpu:sha(encode(gpu))},
   descriptors,packets,exit,completed:true,changes,quality,peakDedicatedBytes,
   window:{fps,low1Fps,frames,seconds,meanMs,p99ms,maxMs,bothRatesMet},
   control:tripleRepeat,deltaFrom42:compare42(baseline,previousGpu,review.window,gpu,peakDedicatedBytes),
   scope:'One parked camera minute per run. Five startup options changed together. The comparison cannot isolate any one option or establish console image quality. Listed GPU families cover complete reports with a per-shader reporting threshold.'
 };
 return {review,metrics,gpu,outcome};
}

if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const results=await audit();
 const files=Object.entries(results).map(([name,value])=>{
   // summarize hashes the Windows-formatted minute review.
   const raw=encode(value);
   const bytes=name==='review'?Buffer.from(raw.toString().replaceAll('\n','\r\n')):raw;
   if(name!=='outcome')assert.equal(sha(bytes),results.outcome.sha[name]);
   return [join(lab,name+'-44.json'),bytes];
 });
 if(op==='write'){
   assert(files.every(([path])=>!existsSync(path)),'report already exists');
   for(const [path,bytes] of files)fresh(path,bytes);
 }
 for(const [path,bytes] of files)assert(read(path).equals(bytes),'report mismatch '+path);
 const {outcome,gpu,metrics}=results;
 console.log(JSON.stringify({window:outcome.window,deltaFrom42:outcome.deltaFrom42,gpuFrames:gpu.card.frames,
   graphics:gpu.queues.graphics.perFrame,gpu3dPct:metrics.gpu.meanPct},null,2));
}
