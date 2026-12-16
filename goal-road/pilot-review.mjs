// Read-only replay of controller evidence. Does not signal the game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {basename,resolve,join} from 'node:path';
import {target,validate,cameraReady,wakeReady,nativeProof} from './water-pilot.mjs';
import {records,result} from './pad.mjs';
import {read,pathCheck} from './vram-package.mjs';
import {hash,playerHash} from './launch.mjs';
import {verifyIdle} from './idle-scene.mjs';
import {compareFrames} from './camera-shift.mjs';
import {verified,prefix} from './pilot-state.mjs';
import {report} from './lmb-report.mjs';
import {anchorEngine,isQuality,isNativeMinute,qualityProof} from './pilot-quality.mjs';

const json=p=>JSON.parse(read(p));
export function order(names){
 return /^player( wake( nudge)?)? pan-right pan-left( tilt-up tilt-down)?$/.test(names.join(' '));
}
export function location(id){
 const {lab,arm,runtime,report:folder}=target(id);
 assert(lab);
 const start=json(join(runtime,'tests',arm,'started.json'));
 const run=resolve(runtime,start.run);
 assert(run===join(runtime,'logs',basename(run))&&basename(run).endsWith((isQuality(start.sha256)?'-4k60-':'-4k30-')+id)&&start.mode===id);
 const req=json(join(run,'request.json'));
 assert.equal(req.sha256,start.sha256);
 assert.deepEqual(req,json(join(folder,'input-'+arm+'.json')));
 const frames=pathCheck(join(run,'frames')),file=join(folder,'check-'+arm+'.jsonl');
 return {req,run,frames,file,arm,folder};
}
export function status(id){
 const {req,run,frames}=location(id);
 const buf=read(join(run,'play.log.err')),log=buf.subarray(0,buf.lastIndexOf(10)+1).toString();
 const lines=log.split(/\r?\n/);
 const newest=pattern=>lines.findLast(x=>x.includes(pattern))??null;
 const stopped=fs.existsSync(join(frames,'bench','stop')),closed=fs.existsSync(join(run,'exit.json'));
 const paused=stopped||closed;
 return {id,run,save:req.slots.SARC0015,closed,stopped,events:records(log).rows,
   context:newest('Jjamppong pilot context '),camera:newest('Jjamppong isolated camera '),entry:newest('Jjamppong isolated wake '),
   advertised:paused?[]:[...(cameraReady(log)?['pan']:[]),...['wake','nudge'].filter(x=>wakeReady(log,x))]};
}
export async function replay(id){return inspect(id,null)}
export async function checkpoint(id,pitch){
 assert.equal(typeof pitch,'boolean');
 return inspect(id,pitch);
}
// Validate immutable input receipts. A running trial may legitimately write
// its own saves or cache, so never derive a new baseline from those folders.
export function nativeInputs(req,seed,warm,baseline,reference){
 assert.equal(baseline.sha256,anchorEngine);
 assert.equal(baseline.balance,'lmb-pad-17');
 assert.equal(req.verified.titleHash,baseline.verified.titleHash);
 for(const key of ['slots','fullDigest','inputSha256','snapshotSha256','titleConfig','playerHash','test','rtShadows','heatHaze'])
   assert.deepEqual(req[key],baseline[key],key);
 assert.deepEqual(seed,{slots:baseline.slots,fullDigest:baseline.fullDigest,digest:baseline.inputSha256});
 assert.equal(reference.mode,baseline.balance);
 assert.equal(warm.mode,req.balance);
 assert.equal(warm.snapshotSha256,baseline.snapshotSha256);
 for(const key of ['prior','sha256','stats'])assert.deepEqual(warm[key],reference[key],key);
}
async function inspect(id,pitch){
 const {req,run,frames,file,arm,folder}=location(id);
 validate(id,req);
 assert(req.parkedFixture==='v457'&&req.slots.SARC0015==='v457');
 const native=isNativeMinute(req.sha256);
 if(native)nativeInputs(req,json(join(folder,'seed-'+arm+'.json')),json(join(folder,'warm-'+arm+'.json')),
   json(join(folder,'input-pad-17.json')),json(join(folder,'warm-pad-17.json')));
 const raw=read(join(run,'play.log.err'));
 const evidence=report(raw),log=raw.subarray(0,evidence.bytes).toString();
 const text=read(file).toString();
 assert(text.endsWith('\n'),'incomplete action row');
 const data=text.trimEnd().split('\n').map(s=>JSON.parse(s));
 const steps=data.filter(x=>x.action),names=steps.map(r=>r.action);
 const resumable=pitch!==null;
 const state=resumable?prefix(data,pitch):null;
 if(resumable){
   assert.deepEqual(state.steps,names);
   const bench=join(frames,'bench');
   assert(!fs.existsSync(join(bench,'stop'))&&!fs.existsSync(join(run,'exit.json')));
   assert.deepEqual(fs.readdirSync(bench).filter(s=>/^step-/i.test(s)).sort(),steps.map(r=>'step-'+String(r.seq).padStart(3,'0')+'.txt'));
   const {rows,tail}=records(raw.toString());
   assert(rows.length===steps.length*2+1&&!tail.includes('Jjamppong QA '),'additional or pending input');
 }else{
   assert(order(names)&&data.at(-1).complete===true,'not a completed two-way check');
   assert.deepEqual(names,data.at(-1).steps);
 }
 assert((resumable&&steps.length===1||evidence.renderReady)&&evidence.isolated&&evidence.water.flags.hostRtOn&&
   !evidence.water.flags.deviceFaultMarker&&!evidence.water.flags.samplesWithFg);
 const scene=n=>{
   assert(Number.isSafeInteger(n)&&n>0);
   const file=join(frames,'frame-'+n+'.png');
   return {id:n,file,digest:hash(read(file))};
 };
 const proof=[];
 let prev=0;
 for(const [idx,r] of steps.entries()){
   const seq=idx+1,op=r.action;
   assert(seq===r.seq&&r.status==='released'&&r.before.length===2);
   const [a,b,c]=[...r.before,r.after].map(scene);
   assert(prev<a.id&&a.id<b.id&&b.id<c.id);
   prev=c.id;
   const cmd=read(join(frames,'bench','step-'+String(seq).padStart(3,'0')+'.txt')).toString();
   assert.equal(cmd,b.id+' '+op+'\n');
   const first=log.indexOf('Jjamppong QA released seq='+seq+' ');
   assert(first>0);
   const prefix=log.slice(0,log.indexOf('\n',first)+1);
   if(isQuality(req.sha256)&&op!=='player')assert(qualityProof(prefix).length);
   if(native&&op!=='player')assert(nativeProof(prefix).length,'missing native evidence before input release');
   assert.equal(result(prefix,seq,op,b.id),'released');
   assert.equal(records(prefix).rows.length,2*seq+1);
   assert(a.digest!==undefined&&[a,b].every(x=>(x.digest===playerHash)===(op==='player'))&&c.digest!==playerHash);
   const item={seq,op,frames:[a.id,b.id,c.id],digests:[a,b,c].map(f=>f.digest)};
   if(op==='wake'||op==='nudge'){
     item.match=await verifyIdle(a,b);
     assert.deepEqual(r.match,item.match);
   }
   if(op.startsWith('pan-')||op.startsWith('tilt-')){
     const motion=await compareFrames([a.file,b.file,c.file],op.startsWith('tilt-')?'y':'x');
     assert(verified(op,motion));
     assert.deepEqual(motion,json(join(folder,'check-'+arm+'-'+op+'.json')));
     item.idle=motion.idle.direction;
     const {direction,medianX4kPx,medianY4kPx,matches,agree}=motion.action;
     item.action={direction,medianX4kPx,medianY4kPx,matches,agree};
   }
   proof.push(item);
 }
 if(resumable){
   assert.equal(read(file).toString(),text,'checkpoint changed');
   return state;
 }
 return {id,run,engine:req.sha256,fullDigest:req.fullDigest,logPrefixBytes:evidence.bytes,logPrefixSHA256:evidence.sha256,proof};
}
if(import.meta.main){
 const [mode,id,...extra]=process.argv.slice(2);
 assert(!extra.length&&['status','replay'].includes(mode));
 console.log(JSON.stringify(mode==='status'?status(id):await replay(id),null,2));
}
