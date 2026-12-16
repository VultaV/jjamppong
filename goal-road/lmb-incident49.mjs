// Incident only. Never synthesize a complete minute or "repair" a journal with omitted entries.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {decodeTiles} from './pilot-tile-log.mjs';
import {receipts} from './lmb-gap49-review.mjs';
const root=join(base,'reports/vram'),lab=join(root,'lmb-gap49');
const pins={
 'play.log.err':'542865e0b271153676948f8ed70be148b2bd7829577d56be52ab0074a7a3c7f0',
 'play.log':'0fda75d6951886ef61874b9fb961ddf7b96e247e333618402e38ecd68dcc07a1',
 'exit.json':'60e2e2a8c03f38d06261cf4d6f1851ed120cef16fac97d9cfeb2970cf05741ee',
 'request.json':'7573d2da27c89ee80c5f273aa8ea39d24957a5551716dfc72ce7463ffc3a3d4d',
 'frametimes.us':'44a6e0325c7263cdcdcf39dbbae3c3d0f4cc4a0a57caae8040e9829adf3b3699',
 'memory-49.ndjson':'ed974ceffcfa6bd5b17e11b2c5171c01de8c66b0000facd3082339af950fe1ee',
 'pilot-run.log':'b9ec433e795bfcae62c3c4e8d865e81bb06636a105760f6d13f0167c06197b65',
 'incident-44.json':'8dfd99a12f764e73cb6548d1e87ab5febf3fb1e0ff30d153c2e74a7216f702d1'
};
const range=a=>[Math.min(...a),Math.max(...a)];
const sum=rows=>rows.reduce((s,x)=>s+x.bytes,0);
const pieces=x=>[x.generation,x.slot,x.offset,x.bytes].join('/');
const groups=(xs,key)=>Object.entries(Object.groupBy(xs,key));
export function observed(trace,generation,size){
 assert(trace.available&&trace.wrapped===0);
 const {events,missed}=trace;
 const rows=events.filter(x=>x.generation===generation),release=rows.at(-1);
 assert(release?.action==='release'&&release.bytes===size&&rows.filter(x=>x.action==='release').length===1);
 const takes=rows.filter(x=>x.action==='take').sort((a,b)=>a.offset-b.offset);
 assert(takes.length&&new Set(takes.map(x=>x.slot)).size===1);
 let end=0;
 const links=takes.map(t=>{
   assert.equal(t.offset,end,'observed gap or overlap');end+=t.bytes;
   const chain=rows.filter(x=>pieces(x)===pieces(t));
   assert.match(chain.map(x=>x.action).join('/'),/^take\/mapPlan\/idle(?:\/reuse\/idle)*\/idleNull\/returning$/);
   const [lastIdle,plan,ret]=chain.slice(-3);
   assert(chain.slice(0,-1).every(x=>x.buffer===t.buffer&&x.chunk===t.chunk&&t.kind===x.kind));
   const sent=events.find(x=>x.seq>plan.seq&&x.action==='nullSent');
   assert(sent&&sent.seq<ret.seq&&sent.started===plan.started&&sent.frame===plan.frame);
   assert(sent.us>=plan.us&&ret.us>=sent.us&&ret.us<=release.us);
   return {kind:t.kind,buffer:t.buffer,chunk:t.chunk,bytes:t.bytes,offset:t.offset,
     take:t.seq,plan:plan.seq,marker:sent.seq,returned:ret.seq,frame:ret.frame,
     idleUs:plan.us-lastIdle.us,delayUs:ret.us-sent.us,completionDelta:ret.finished-sent.started};
 });
 assert.equal(end,size);
 assert.equal(rows.filter(x=>x.action!=='release').length,
   rows.filter(x=>x.action!=='release'&&takes.some(t=>pieces(t)===pieces(x))).length);
 const waves=groups(links,x=>x.marker).map(([k,v])=>{
   const marker=events.find(x=>x.seq===Number(k));
   return {marker,kind:[...new Set(v.map(x=>x.kind))],chunks:v.length,bytes:sum(v),frameRange:range(v.map(x=>x.frame)),
     idleUs:range(v.map(x=>x.idleUs)),observedDelayUs:range(v.map(x=>x.delayUs)),delta:range(v.map(x=>x.completionDelta))};
 });
 const frameTotals=groups(events.filter(x=>['release','returning'].includes(x.action)),x=>x.frame).map(([k,v])=>{
   const a=v.filter(x=>x.action==='release'),b=v.filter(x=>x.action==='returning');
   return {frame:Number(k),released:a.length,releasedBytes:sum(a),returned:b.length,returnedBytes:sum(b)};
 });
 return {journal:{count:events.length,missed,wrapped:trace.wrapped,complete:!missed,simulation:false},
   generation,slot:takes[0].slot,release,observedActions:Object.fromEntries(groups(rows,x=>x.action).map(([k,v])=>[k,v.length])),
   frameTotals,waves,links,lastMarkerToReleaseUs:release.us-Math.max(...waves.map(x=>x.marker.us)),
   limitations:'Observed rows only. Missing entries are not assigned to any generation. Matching by IDs and nearby markers cannot establish GPU retirement or address ownership.'};
}
function proof(n){
 const {folder,arm,req,run}=location('lmb-pad-'+n);
 const load=k=>read(join(folder,k+'-'+arm+'.json'));
 assert(load('input').equals(read(join(run,'request.json'))));
 return {req,seed:JSON.parse(load('seed')),warm:JSON.parse(load('warm'))};
}
export function incident(){
 const id='lmb-pad-49',{folder,arm,req,run}=location(id);
 receipts(proof(46),proof(49));
 const data={};
 for(const [k,hash] of Object.entries(pins)){
   data[k]=read(join(k==='incident-44.json'?join(root,'lmb-quality44'):['memory-49.ndjson','pilot-run.log'].includes(k)?lab:run,k));
   assert.equal(sha(data[k]),hash,k);
 }
 const prev=JSON.parse(data['incident-44.json']),exit=JSON.parse(data['exit.json']);
 assert(!prev.completed&&prev.exit.code===exit.code&&exit.code===0x887a0005&&exit.signal===null);
 assert(!existsSync(join(folder,'minute-'+arm+'.json')));
 const log=data['play.log.err'].toString(),lines=log.split(/\r?\n/);
 assert.match(log,/QA released seq=1 frame=\d+ interrupted=false/);
 assert(!log.includes('QA started seq=7')&&!log.includes('camera minute v1 event="begin"'));
 assert.match(log,/LMB buffer v1 requested=3 actual=3 width=3840 height=2160 fg=0/);
 assert.match(log,/FSR dispatch render_w=2560 render_h=1440 output_w=3840 output_h=2160/);
 const first=lines.findIndex(x=>x.includes('0x887A0005')),idx=lines.findIndex(x=>x.includes('removal DRED v1'));
 const last=lines.findIndex(x=>x.includes('no list for the copy queue; device removed:')&&x.includes('0x887A0006'));
 assert(first>0&&first<idx&&idx<last);
 const [,address,gen,bytes]=/page fault at GPU address (0x[\da-f]+); allocations it lies in: none; recently freed allocations it lay in: placed buffer heap CardTilesFixed gen=(\d+) bytes=(\d+) \(heap\)/.exec(lines[idx]);
 const partial=[...lines[idx].matchAll(/a list stopped at command ([1-9]\d*) of (\d+) \(op (\d+) (\w+)\)/g)].map(m=>m.slice(1));
 assert.deepEqual(partial,prev.dred.partial);
 assert.equal(Number(bytes),prev.dred.rt.release.bytes);
 const tiles=observed(decodeTiles(log),+gen,+bytes);
 const sample=data['memory-49.ndjson'].toString().trim().split(/\r?\n/).map(x=>JSON.parse(x));
 assert(sample.every((x,i)=>x.package==='play-lmb-refit46'&&x.sample===i&&x.birthUtc===sample[0].birthUtc));
 const tail=sample.at(-1),utc=lines[first].split(' ')[0];
 assert(Date.parse(tail.endUtc)<=Date.parse(utc));
 return {id,engine:req.sha256,run,hashes:pins,completed:false,window:null,exit,
   requestedGapBytes:4096,actualMergeCount:null,firstError:{line:first+1,utc,code:'0x887A0005'},
   dred:{line:idx+1,address,existing:'none reported',recent:'CardTilesFixed',partial,generation:+gen,bytes:+bytes},
   host:{line:last+1,reason:'0x887A0006',reportedAt:'copy queue list request'},
   prior44:{address:prev.dred.address,partial:prev.dred.partial,generation:prev.dred.rt.generation,release:prev.dred.rt.release,pieces:prev.dred.rt.pieces,returnDelayUs:prev.dred.rt.nullSentToReturnUs},
   process:{samples:sample.length,at:tail.endUtc,dedicatedBytes:tail.dedicatedBytes,systemCommitRemainingBytes:tail.systemCommitRemainingBytes,
     gpu3dPct:tail.gpu3dPercent,peakDedicatedBytes:Math.max(...sample.map(x=>x.dedicatedBytes))},tiles,
   limits:'No measured minute, rate, memory budget at fault or image verdict. DRED overlap and a similar breadcrumb do not prove which dispatch, resource, driver or setting caused removal.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const p=incident(),file=join(lab,'incident-49.json'),body=Buffer.from(JSON.stringify(p,null,2)+'\n');
 if(op==='write')fresh(file,body);
 assert(read(file).equals(body));
 const {waves,journal,frameTotals,lastMarkerToReleaseUs}=p.tiles;
 console.log(JSON.stringify({sha:sha(body),first:p.firstError,host:p.host,dred:p.dred,process:p.process,waves,journal,frameTotals,lastMarkerToReleaseUs}));
}

