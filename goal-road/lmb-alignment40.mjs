// Supplemental, read-only 4K comparison. No launch, pad write, frame search,
// transform or acceptance override. The two existing pre-wake PNGs are the
// only eligible images, before any speed-sensitive camera input.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
import {parseDrive} from './drive.mjs';
import {location,replay} from './pilot-review.mjs';
import {evaluate} from './pilot-check.mjs';
import {isQuality,isNativeMinute,qualityProof} from './pilot-quality.mjs';
import {nativeProof} from './water-pilot.mjs';
import {decodeScene,comparison} from './lmb-scatter-scene.mjs';

const targetMs=23600,latestMs=23620,driftMs=50;
const present=/^(\S+Z)\s+INFO\s+larp_gpu::host: Jjamppong presentation route frame=([1-9]\d*) scene_w=3840 scene_h=2160 swap_w=3840 swap_h=2160 requested=0 generated_each=0 running=false xefg_requested=false xefg=false dlssfg_presented=false$/;
const ms=stamp=>{
 const t=Date.parse(stamp);
 assert(Number.isSafeInteger(t)&&new Date(t).toISOString().slice(0,19)===stamp.slice(0,19));
 return t;
};

// Optional extra veto AFTER the normal pilot has identified a stable wake.
// Poll from +22 s, then more frequently approaching the slot. Never relax
// the pilot's own authorization, independent guards or STOP handling.
// Expiry, a failed attempt, or any retry invalidates the comparison.
export function makeWakeSlot(engine){
 const proof=isQuality(engine)?qualityProof:isNativeMinute(engine)?nativeProof:null;
 assert(proof,'not a recognized 4K route');
 let epoch=null,previous=null,stable=null,closed=false;
 return (log,now)=>{
   assert(!closed,'slot already consumed');
   closed=true;
   assert(Number.isSafeInteger(now)&&(previous===null||now>=previous),'clock went backwards');
   const ready=parseDrive(log).renderReady;
   if(!ready){
     assert(epoch===null,'lost world clock');
     closed=false;return 'wait';
   }
   epoch??=ms(ready.at);
   assert.equal(ms(ready.at),epoch,'world clock changed');
   const t=now-epoch;
   assert(t>=0,'future world clock');
   if(t>latestMs)return 'expired';
   const ok=evaluate(log,['player'],now)==='wake'&&proof(log).length>0;
   if(!ok||previous===null||now-previous>500)stable=null;
   if(ok)stable??=now;
   previous=now;
   if(t>=targetMs)return stable!==null&&now-stable>=950?'due':'expired';
   closed=false;return 'wait';
 };
}

// Use both adjacent Present watermarks, never PNG mtime, CPU command
// timestamp or a target frame count. Interval #1 spans Presents 1 -> 2.
export function shutter(id,marks,values){
 assert(Number.isSafeInteger(id)&&id>1&&id<=values.length+1);
 const left=marks.findLast(r=>r.frame<=id),right=marks.find(r=>r.frame>id);
 assert(left&&right&&left.frame>=1&&right.frame<=values.length+1&&right.frame-left.frame===61,'missing adjacent Present marks');
 const sum=(a,b)=>values.slice(a-1,b-1).reduce((s,u)=>{
   assert(Number.isSafeInteger(u)&&u>0&&Number.isSafeInteger(s+u),'bad Present interval');
   return s+u;
 },0);
 const a=left.ms+sum(left.frame,id)/1000,b=right.ms-sum(id,right.frame)/1000;
 assert(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=10,'Present clock discrepancy');
 return {frame:id,loMs:Math.min(a,b),hiMs:Math.max(a,b)};
}
function timing(log,values,ids){
 const epoch=ms(parseDrive(log).renderReady.at),marks=[];
 for(const line of log.split(/\r?\n/)){
   if(!line.includes('Jjamppong presentation route frame='))continue;
   const m=present.exec(line);
   assert(m,'unexpected Present route');
   const frame=+m[2],at=ms(m[1])-epoch;
   assert(Number.isSafeInteger(frame)&&(!marks.length||(marks.at(-1).frame<frame&&marks.at(-1).ms<at)));
   marks.push({frame,ms:at});
 }
 return ids.map(i=>shutter(i,marks,values));
}
export function screen(a,b,results){
 assert.equal(a.shots.length,2);assert.equal(b.shots.length,2);assert.equal(results.length,2);
 const reasons=[];
 if(!a.seed||a.seed!==b.seed)reasons.push('seed');
 if(!a.route||a.route!==b.route)reasons.push('different render modes');
 for(const x of [a,b]){
   if(x.firstAttempt!==true)reasons.push(x.id+' retried');
   if(x.shots[0].frame>=x.shots[1].frame||x.shots[0].hiMs>=x.shots[1].loMs)reasons.push(x.id+' order');
   for(const [i,q] of x.shots.entries()){
     const [lo,hi]=i===0?[targetMs,targetMs+125]:[targetMs+650,targetMs+1250];
     if(!(q.loMs>=lo&&q.hiMs<=hi&&q.hiMs>=q.loMs&&q.hiMs-q.loMs<=10))reasons.push(x.id+' outside slot '+i);
   }
 }
 const offsets=results.map((r,i)=>{
   if(!(r.status==='candidate_only'&&r.geometryCandidate===true&&r.lightCandidate===true&&r.failures.length===0))reasons.push('scene '+i);
   const min=b.shots[i].loMs-a.shots[i].hiMs,max=b.shots[i].hiMs-a.shots[i].loMs;
   if(!(min>=-driftMs&&max<=driftMs))reasons.push('time drift '+i);
   return {min,max,matched:r.summary.matched,displaced:r.summary.displaced,failures:r.failures};
 });
 return {from:a.id,to:b.id,status:reasons.length?'rejected':'candidate_only',reasons,offsets,
   detail:reasons.length?null:results.map(r=>r.detail)};
}
async function load(id){
 assert(/^lmb-pad-[1-9]\d*$/.test(id));
 const {file,run,frames,req}=location(id);
 assert.equal(JSON.parse(read(join(run,'exit.json'))).code,0);
 const evidence=await replay(id);
 const wake=evidence.proof[1],actions=read(file).toString().trim().split(/\r?\n/).map(JSON.parse);
 assert(wake.seq===2&&wake.op==='wake'&&wake.match.scene==='car-idle-v1');
 const firstAttempt=actions[1].seq===2&&actions[1].action==='wake';
 assert.deepEqual(req.output,[3840,2160]);assert(req.rt==='hardware'&&req.fg===false&&req.minuteProtocol===1);
 const route=isQuality(req.sha256)?'quality':'native';
 assert(route==='quality'?req.scale===2/3&&req.cap===60&&req.requiredExtent==='2560x1440':
    isNativeMinute(req.sha256)&&req.scale===null&&req.cap===30&&req.requiredExtent==='3840x2160');
 const text=read(join(run,'frametimes.us')).toString();
 assert(/^(?:[1-9]\d*\r?\n)+$/.test(text));
 const log=read(join(run,'play.log.err')).toString();
 const shots=timing(log,text.trimEnd().split(/\r?\n/).map(Number),wake.frames.slice(0,2));
 const images=[];
 for(const [i,shot] of shots.entries()){
   shot.digest=wake.digests[i];
   images.push(await decodeScene(id,shot,read(join(frames,'frame-'+shot.frame+'.png'))));
 }
 return {info:{id,route,seed:evidence.fullDigest,firstAttempt,shots},images};
}
export async function audit(ids){
 assert(ids.length>=2&&new Set(ids).size===ids.length);
 const ref=await load(ids[0]),inputs=[ref.info],pairs=[];
 for(const id of ids.slice(1)){
   const test=await load(id);
   inputs.push(test.info);
   pairs.push(screen(ref.info,test.info,ref.images.map((img,i)=>comparison(img,test.images[i]))));
 }
 return {scope:'Pre-wake 4K stills only. Present-based times are estimates in milliseconds from render_ready. No gameplay, motion, benchmark, PS5 Pro or acceptance claims.',inputs,pairs};
}
if(import.meta.main){
 const ids=process.argv.slice(2);
 console.log(JSON.stringify(await audit(ids.length?ids:[29,31,32,37,38].map(n=>'lmb-pad-'+n)),null,2));
}
