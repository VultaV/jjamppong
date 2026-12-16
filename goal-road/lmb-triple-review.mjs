// Compare a completed run or a closed timeout against the earlier settings.
// Kind seven is only meaningful for this specific audited source.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {stage} from './water-stage.mjs';
import {location,replay} from './pilot-review.mjs';
import {tripleArm,tripleRepeat,tripleSource,tripleEngine,validateTriple} from './pilot-quality.mjs';
import {snapshot} from './lmb-qobserve-review.mjs';
import {relay} from './lmb-qobserve-incident.mjs';
import {fromLog} from './lmb-preset-evidence.mjs';
import {batches} from './lmb-flight40-events.mjs';
import {metrics} from './lmb-anchor-metrics.mjs';
const lab=join(base,'reports/vram/lmb-triple');
export function buffers(text){
 const all=text.split(/\r?\n/).filter(s=>s.includes('Jjamppong LMB buffer v1 '));
 assert(all.length>0,'missing runtime swap-chain descriptor');
 return all.map(s=>{
   const m=/Jjamppong LMB buffer v1 requested=(\d+) actual=(\d+) width=(\d+) height=(\d+) fg=(\d+) xe=(true|false) streamline=(true|false)$/.exec(s);
   assert(m,'invalid swap-chain marker');
   const [requested,actual,width,height,fg]=m.slice(1,6).map(Number);
   assert(width>0&&height>0&&requested===3&&actual===3&&fg===0&&m[6]==='false'&&m[7]==='false','unexpected buffers or frame generation path');
   return {requested,actual,width,height,fg,xe:false,streamline:false};
 });
}
export function packetReview(text){
 return batches(text,{presentTagged:true}).map(batch=>{
   const selected=batch.rows.find(r=>r.id===batch.end.target);
   const role=!selected?'unknown':selected.kind===7?'present-copy':selected.kind===1?'ordinary-tail':'other';
   return {...batch,selected,role};
 });
}
export async function audit(arm=tripleRepeat){
 assert([tripleArm,tripleRepeat].includes(arm));
 const n=arm.slice(-2);
 const {req,run,folder,frames:frameDir}=location(arm);
 assert(validateTriple(req)&&req.sha256===tripleEngine);
 const src=stage(false,'triple');
 assert.equal(src.output,tripleSource);
 assert.deepEqual(src.changed.map(c=>c.path),['crates/larp-gpu/src/host.rs']);
 const log=read(join(run,'play.log')),err=read(join(run,'play.log.err'));
 const exit=JSON.parse(read(join(run,'exit.json')));
 const previous=JSON.parse(read(join(base,'reports/vram/lmb-flight/flight.json')));
 assert.equal(previous.source,src.origin);
 assert.equal(previous.save,req.fullDigest);
 const values=snapshot(log.toString(),fromLog(log.toString()));
 assert.deepEqual(previous.quality,values);
 const descriptors=buffers(err.toString()),packets=packetReview(err.toString());
 const memory=read(join(lab,'memory-'+n+'.ndjson'));
 const all=memory.toString().trim().split(/\r?\n/).map(JSON.parse);
 assert(all.length&&all.every((r,i)=>r.sample===i&&r.package==='play-lmb-triple'&&r.birthUtc===all[0].birthUtc&&Number.isSafeInteger(r.dedicatedBytes)));
 const result={trial:arm,source:tripleSource,engine:tripleEngine,save:req.fullDigest,
    sha:{log:sha(log),err:sha(err),memory:sha(memory)},descriptors,packets,exit,
    sameFirstSettingsAs40:true,peakDedicatedBytes:Math.max(...all.map(r=>r.dedicatedBytes))};
 if(exit.code===0){
   if(arm===tripleArm){
     const steps=(await replay(arm)).proof.map(p=>p.op);
     assert.deepEqual(steps,['player','wake','pan-right','pan-left','tilt-up','tilt-down']);
     assert(!existsSync(join(frameDir,'bench','step-007.txt'))&&!existsSync(join(folder,'minute-pad-41.json')));
     const cameras=err.toString().split(/\r?\n/).filter(l=>l.includes('Jjamppong isolated camera v1'));
     assert(cameras.at(-1).endsWith('can_pan=false why="cinematic"'));
     return {...result,completed:false,steps,window:null,stop:'no-minute-command-cinematic'};
   }
   const data=await metrics(n),review=JSON.parse(read(join(lab,'review-'+n+'.json')));
   assert.deepEqual(data,JSON.parse(read(join(lab,'metrics-'+n+'.json'))));
   assert.equal(review.logHash,result.sha.err);
   const {fps,low1Fps,frames,seconds,p99ms,maxMs}=review.window;
   return {...result,completed:true,window:{fps,low1Fps,frames,seconds,p99ms,maxMs}};
 }
 const facts=relay(err.toString(),exit);
 const slow=packets.filter(p=>p.end.why==='slow');
 assert.equal(slow.length,2);
 assert.deepEqual(slow[0],slow[1]);
 for(const [i,p] of slow.entries()){
   const s=facts.samples[i].sample;
   assert.equal(p.end.target,+s.target);
   assert.equal(p.end.q,0);
   assert.equal(p.end.last,+s.gfx_sent);
   assert.equal(p.end.missing,0);
   assert(p.selected);
 }
 const [begin,end]=facts.samples.map(s=>Date.parse(s.at));
 const samples=all.filter(r=>Date.parse(r.gpu3dBeginUtc)>begin&&Date.parse(r.gpu3dEndUtc)<end);
 assert(samples.length&&samples.every(r=>Number.isFinite(r.gpu3dPercent)));
 return {...result,completed:false,window:null,facts,firstIncomplete:slow[0].selected,
   observedRole:slow[0].role,betweenSamples:samples.length,maxGpu3dPercent:Math.max(...samples.map(r=>r.gpu3dPercent))};
}
if(import.meta.main){
 const [op,n,...rest]=process.argv.slice(2);assert(!rest.length&&['write','verify'].includes(op));
 assert(['41','42'].includes(n));
 const result=await audit('lmb-pad-'+n),file=join(lab,'outcome-'+n+'.json');
 if(op==='write')fresh(file,JSON.stringify(result,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(file)),result);
 console.log(result.descriptors,result.completed,result.window??result.firstIncomplete,result.observedRole);
}
