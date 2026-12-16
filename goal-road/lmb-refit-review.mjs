// Cross-check unmodified trial 43 against a closed refit minute and its
// independent OS counters. The snapshots describe CPU recording, not execution.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {stage} from './water-stage.mjs';
import {location} from './pilot-review.mjs';
import {reviewMinute} from './pilot-minute-review.mjs';
import {byEngine,assertObserverRoute,validateRefit,validateTriple} from './pilot-quality.mjs';
import {buffers,packetReview} from './lmb-triple-review.mjs';
import {reflectionOnly,summarize} from './lmb-reflection-review.mjs';
import {audit as scenes} from './bogdy-scene.mjs';

const root=join(base,'reports/vram');
const json=p=>JSON.parse(read(p));
const encode=data=>Buffer.from(JSON.stringify(data,null,2)+'\n');
const keysA='checked denied raced rebuilt accepted'.split(' ');
const keysB='emitted requested denied_posts posted denied_posted released scratch no_memory larger unplaced'.split(' ');
const marker=(name,keys)=>new RegExp('^(\\S+Z)\\s+INFO\\s+larp_gpu::rt: Jjamppong RT refit '+name+' v1 '+keys.map(k=>k+'=(\\d+)').join(' ')+'$');

export function counts(text,through){
 const a=marker('readiness',keysA),b=marker('accounting',keysB);
 const snapshots=[];
 let pending=null;
 for(const line of text.split(/\r?\n/)){
   if(line.includes('Jjamppong RT refit readiness v1 declined '))continue;
   if(line.includes('Jjamppong RT refit readiness v1')){
     const m=line.match(a);
     assert(m&&!pending,'missing or malformed readiness record');
     pending={utc:m[1],...Object.fromEntries(keysA.map((k,i)=>[k,+m[i+2]]))};
   }else if(line.includes('Jjamppong RT refit accounting v1')){
     const m=line.match(b);
     assert(m&&pending,'orphan accounting record');
     const gap=Date.parse(m[1])-Date.parse(pending.utc);
     assert(gap>=0&&gap<100,'missing adjacent counters');
     for(const [i,k] of keysB.entries())pending[k]=+m[i+2];
     for(const k of [...keysA,...keysB]){
       assert(Number.isSafeInteger(pending[k]));
       assert(!snapshots.length||pending[k]>=snapshots.at(-1)[k],'counter reset: '+k);
     }
     snapshots.push(pending);pending=null;
   }else if(line.includes('Jjamppong water interval v1 through=')){
     const m=/^(\S+Z).*Jjamppong water interval v1 through=(\d+) /.exec(line);
     const row=snapshots.at(-1);
     assert(m&&row&&!pending&&!row.through,'missing RT counters');
     const gap=Date.parse(m[1])-Date.parse(row.utc);
     assert(gap>=0&&gap<100,'late counters');
     row.through=+m[2];
   }
 }
 assert(!pending&&snapshots.length>1);
 assert(snapshots[0].checked===0&&snapshots[0].emitted===0);
 const ends=snapshots.slice(1).map(o=>o.through);
 assert(ends.every((x,i)=>Number.isSafeInteger(x)&&x>(ends[i-1]??0)));
 const start=ends.indexOf(through[0]);
 assert(start>=0&&through.length>0);
 assert.deepEqual(ends.slice(start,start+through.length),through);
 const before=snapshots[start],end=snapshots[start+through.length];
 assert(end.checked>before.checked,'inactive refit instrumentation');
 const deltas=Object.fromEntries([...keysA,...keysB].map(k=>[k,end[k]-before[k]]));
 const last=snapshots.at(-1);
 return {snapshots,coveringIntervals:deltas,last,
   checkedMinusEmitted:last.checked-last.emitted,requestedMinusPosted:last.requested-last.posted,
   note:'Separate atomic snapshots may straddle concurrent recording. The interval totals include the edges outside the measured minute.'};
}

const keysC='short missing unowned unaligned invalid placement limit allocation address claim raced other buffers bytes emitted'.split(' ');
export function recovery(text,snapshots){
 const pattern=marker('scratch',keysC);
 const lines=text.split(/\r?\n/).filter(l=>l.includes('Jjamppong RT refit scratch v1'));
 assert.equal(lines.length,snapshots.length,'incomplete recovery coverage');
 const rows=[];
 for(const [i,line] of lines.entries()){
   const m=line.match(pattern);
   assert(m,'invalid scratch counters');
   const dt=Date.parse(m[1])-Date.parse(snapshots[i].utc);
   assert(dt>=0&&dt<100);
   const row={utc:m[1]};
   for(const [j,k] of keysC.entries()){
     row[k]=+m[j+2];
     assert(Number.isSafeInteger(row[k])&&row[k]>=(rows.at(-1)?.[k]??0),'scratch counter reset '+k);
   }
   rows.push(row);
 }
 const last=rows.at(-1);
 const unresolved=keysC.slice(4,12).reduce((s,k)=>s+last[k],0);
 return {rows,last,unresolved,unaccounted:last.short-unresolved-last.emitted,
   note:'Totals are cumulative. Bytes are requested reservation volume, not peak usage. Counters do not prove GPU execution.'};
}

export async function audit(n){
 assert([45,46].includes(n));
 const id='lmb-pad-'+n;
 const {req,run,folder,arm}=location(id);
 const p=byEngine(req.sha256);
 assert(p);assertObserverRoute(id,p.mode);
 assert(validateRefit(req));
 const prev=location('lmb-pad-43');
 assert(validateTriple(prev.req));
 const lab=join(root,'lmb-'+p.mode);
 const src=stage(false,p.stage);
 assert.equal(src.output,p.source);
 assert.equal(sha(read(join(p.runtime,'Jjamppong.exe'))).toUpperCase(),p.engine);
 assert.equal(sha(read(join(p.runtime,'files.json'))),req.verified.manifest);
 const warm=json(join(folder,'warm-'+arm+'.json'));
 const seed=json(join(folder,'seed-'+arm+'.json'));
 assert.deepEqual(warm,{...json(join(folder,'warm-pad-43.json')),mode:id});
 assert.deepEqual(seed,json(join(folder,'seed-pad-43.json')));
 assert.deepEqual(seed,{slots:req.slots,digest:req.inputSha256,fullDigest:req.fullDigest});
 const exit=json(join(run,'exit.json')),raw=read(join(run,'play.log.err')),log=raw.toString();
 assert(exit.code===0&&exit.signal===null);
 const title=read(join(run,'play.log'));
 const original=read(join(location('lmb-pad-42').run,'play.log')).toString();
 const quality=reflectionOnly(original,title.toString());
 assert.deepEqual(quality,reflectionOnly(original,read(join(prev.run,'play.log')).toString()));
 const display=buffers(log);
 assert(display.every(d=>d.width===3840&&d.height===2160));
 const review=await reviewMinute(id);
 assert.equal(review.exe,p.engine);assert.equal(review.source,p.source);
 const {gpu,metrics}=summarize(review,raw,read(join(run,'frametimes.us')),read(join(lab,'memory-'+n+'.ndjson')),exit,p.mode);
 const refit=counts(log,review.window.coveringIntervals.through);
 if(n===46)refit.fallback=recovery(log,refit.snapshots);
 else assert(!log.includes('Jjamppong RT refit scratch v1'));
 const scene=await scenes([prev.req.balance,id]);
 const reference=json(join(root,'lmb-reflection/review-43.json'));
 assert.equal(reference.logHash,sha(read(join(prev.run,'play.log.err'))));
 const diff=k=>+(review.window[k]-reference.window[k]).toFixed(6);
 const outcome={id,exit,display,quality,engine:p.engine,source:p.source,manifest:req.verified.manifest,
  titleLogSHA256:sha(title),minuteSHA256:sha(read(join(folder,'minute-'+arm+'.json'))),
  warmSHA256:sha(read(join(folder,'warm-'+arm+'.json'))),inputSHA256:sha(read(join(folder,'input-'+arm+'.json'))),
  seedSHA256:sha(read(join(folder,'seed-'+arm+'.json'))),packets:packetReview(log),window:review.window,
  gpu3dPct:metrics.gpu.meanPct,graphicsMs:gpu.queues.graphics.perFrame.total,
  deltaFrom43:{fps:diff('fps'),low1Fps:diff('low1Fps'),p99ms:diff('p99ms')},
  matchedScene:scene.comparison.matchedScene,refit};
 return {review,metrics,gpu,scene,outcome};
}
if(import.meta.main){
 const [op,n,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op)&&['45','46'].includes(n));
 const results=await audit(+n);
 const lab=join(root,'lmb-'+byEngine(results.review.exe).mode);
 const out=Object.entries(results).map(([name,data])=>[join(lab,name+'-'+n+'.json'),
   encode(data)]);
 for(const [file,data] of out)if(existsSync(file)||op==='verify')assert(read(file).equals(data),file);
 for(const [file,data] of out)if(op==='write'&&!existsSync(file))fresh(file,data);
 const {id,window,refit,deltaFrom43,gpu3dPct,graphicsMs}=results.outcome;
 console.log(JSON.stringify({id,fps:window.fps,low:window.low1Fps,deltaFrom43,gpu3dPct,graphicsMs,
   last:refit.last,fallback:refit.fallback?.last,intervals:refit.coveringIntervals,matched:results.scene.comparison.matchedScene}));
}
