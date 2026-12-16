// Offline, fixed trial IDs. Preserve disqualification even for a fast result.
import assert from 'node:assert/strict';
import {join,relative} from 'node:path';
import {location,replay} from './pilot-review.mjs';
import {reviewMinute} from './pilot-minute-review.mjs';
import {focusEngine,focusSource} from './pilot-quality.mjs';
import {decodeTiles} from './pilot-tile-log.mjs';
import {base,read} from './vram-package.mjs';
import {report} from './lmb-report.mjs';
import {hash} from './launch.mjs';
import {readdirSync} from 'node:fs';

function load(n){
 const id='lmb-pad-'+n;
 const {run,frames,folder,req,arm}=location(id);
 const path=name=>join(run,name);
 const raw=read(path('play.log.err')),log=raw.toString();
 assert(req.sha256===focusEngine&&req.verified.source===focusSource&&req.verified.engine===focusEngine);
 const {balance,hostMap,...common}=req;
 assert(balance===id&&req.oneQueue===true&&req.fg===false&&req.rt==='hardware');
 const {mode,...cache}=JSON.parse(read(join(folder,'warm-'+arm+'.json')));
 assert(mode===id);
 const streams=[...['request.json','play.log.err','play.log','exit.json','frametimes.us'].map(path),
  join(folder,'seed-'+arm+'.json'),join(folder,'check-'+arm+'.jsonl'),join(folder,'warm-'+arm+'.json'),
  join(base,'reports/vram/lmb-focus/memory-'+n+'.ndjson')];
 const hashes=Object.fromEntries(streams.map(f=>[relative(base,f).replaceAll('\\','/'),hash(read(f))]));
 const exit=JSON.parse(read(path('exit.json')));
 assert(exit.signal===null);
 const data=report(raw);
 return {id,run,frames,common,cache,hostMap,log,exit,hashes,data};
}

export async function evidence(){
 const a=load(14),b=load(15);
 assert.deepEqual(a.common,b.common);
 assert.deepEqual(a.cache,b.cache);
 assert.equal(a.hostMap,'base');
 assert.equal(b.hostMap,'mix16');
 assert.equal(a.exit.code,0);
 const qa=await replay(a.id);
 assert.equal(qa.proof.length,6);
 await assert.rejects(reviewMinute(a.id),/capture during timed session/);
 const at=name=>Number(new RegExp('camera minute v1 event="'+name+'" frame=(\\d+)').exec(a.log)[1]);
 const armed=at('armed'),begin=at('begin'),done=at('done');
 const png=readdirSync(a.frames).flatMap(f=>{
   const m=/^frame-(\d+)\.png$/.exec(f);
   return m&&+m[1]>armed&&+m[1]<=done?[+m[1]]:[];
 });
 assert.deepEqual(png,[4096]);
 assert(armed<png[0]&&png[0]<begin&&begin<done);
 assert.equal(b.exit.code,0x887a0005);
 assert(b.log.includes('locks=16384 map=Mixed(14)'));
 assert(b.log.includes('device-removed data (DRED) on'));
 assert(b.log.includes('host queues: one (LARP_ONE_QUEUE=1)'));
 const lines=b.log.split(/\r?\n/);
 const line=re=>{const i=lines.findIndex(s=>re.test(s));assert(i>=0);return {line:i+1,at:lines[i].split(' ')[0]}};
 const first=line(/0x887A0005/),copyFailure=line(/copy queue: no list.*0x887A0005/);
 const last=line(/no list for the copy queue; device removed: .*0x887A0006/);
 assert(first.line<copyFailure.line&&copyFailure.line<last.line);
 assert(!/page fault at GPU address|breadcrumbs \(commands done\/recorded\)|Jjamppong removal DRED v1/i.test(b.log));
 const journal=decodeTiles(b.log);
 assert(journal.available);
 const {events,wrapped,missed}=journal;
 const actions=Object.fromEntries(Object.entries(Object.groupBy(events,e=>e.action)).map(([k,v])=>[k,v.length]));
 const released=events.filter(e=>e.action==='release').map(e=>({generation:e.generation,seq:e.seq,frame:e.frame,bytes:e.bytes,started:e.started,finished:e.finished}));
 const budget=b.data.budgets.at(-1);
 const ageMs=Date.parse(first.at)-Date.parse(budget.utc);
 assert(Number.isFinite(ageMs)&&ageMs>0);
 const submissions=[...new Set([...b.log.matchAll(/in the line at the removal, submission (\d+)/g)].map(m=>+m[1]))];
 return {release:focusEngine,source:focusSource,save:a.common.fullDigest,warm:a.cache.sha256,comparable:false,
   control:{id:a.id,exit:a.exit,hashes:a.hashes,qa:qa.proof.map(r=>r.op),armed,begin,done,png,
     excluded:'capture during timed session',suspendTimeout:a.log.includes('did not finish suspending in time')},
   mixed:{id:b.id,exit:b.exit,hashes:b.hashes,qa:b.data.qa,first,copyFailure,last,submissions,
     dredEnabled:true,reportedFaultAddress:null,reportedStoppedOp:null,budget,ageMs,
     journal:{wrapped,missed,kept:events.length,first:events[0],last:events.at(-1),actions,released}},
   limits:['No accepted A/B measurement. No automatic promotion.',
    'The first error line is a CPU observation, not the faulting GPU operation.',
    'A recycled generation number is not comparable between processes. No address or command was reported.']};
}
if(import.meta.main)console.log(JSON.stringify(await evidence(),null,2));
