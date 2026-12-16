// Validate observed fence values and summarize closed 20 without treating a
// process exit code as a driver report. No host or game access.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read,base} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {retainEngine,retainSource} from './pilot-quality.mjs';
import {phase} from './water-auto.mjs';

const max=(1n<<64n)-1n,keys=['gfx','compute','copy','tiles'];
export function fenceSample(line){
 const parts=line.split('Jjamppong LMB relay v1 ');
 assert.equal(parts.length,2);
 const labels=['queue','target','state',...keys.map(k=>k+'_done'),...keys.map(k=>k+'_sent'),'invalid_mask','started','finished'];
 const fields=parts[1].trim().split(' ').map(s=>s.split('='));
 assert.deepEqual(fields.map(([k])=>k),labels);
 assert(fields.every(f=>f.length===2));
 const r=Object.fromEntries(fields);
 for(const k of labels)if(k!=='queue'&&k!=='state')assert(/^(0|[1-9]\d*)$/.test(r[k])&&BigInt(r[k])<=max);
 assert(['graphics','compute','unknown'].includes(r.queue));
 const done=keys.map(k=>BigInt(r[k+'_done']));
 const mask=done.reduce((n,v,i)=>v===max?n|(1<<i):n,0);
 assert.equal(Number(r.invalid_mask),mask);
 const d=r.queue==='graphics'?done[0]:r.queue==='compute'?done[1]:max;
 const target=BigInt(r.target);
 assert.equal(r.state,d===max||target===max?'invalid':d>=target?'reached':'behind');
 return r; // strings preserve all 64 bits
}
export function incident(){
 const {req,run}=location('lmb-pad-20');
 const dir=join(base,'reports/vram/lmb-retain');
 const load=p=>JSON.parse(read(p));
 const stack=load(join(dir,'stacks-20.json'));
 const raw=read(join(run,'play.log.err')),log=raw.toString();
 const exit=load(join(run,'exit.json'));
 assert.equal(req.sha256,retainEngine);
 assert.equal(req.verified.source,retainSource);
 assert(req.retainUploads===true&&req.cardSnapshot===undefined&&req.anchorMode==='Guard');
 assert.equal(sha(raw).toUpperCase(),stack.logSHA256);
 assert.equal(stack.exeSHA256,retainEngine);
 assert(exit.code===0x887a0005&&exit.signal===null&&phase(log,true)==='fault');
 const rows=log.split(/\r?\n/);
 const row=pattern=>{
   const index=rows.findIndex(s=>pattern.test(s));assert(index>=0,pattern.source);
   return {line:index+1,at:rows[index].split(' ')[0],values:pattern.exec(rows[index]).slice(1)};
 };
 const wait=row(/ERROR larp_gpu::host: card wait for the relay exceeded LARP_CARD_WAIT_BOUND_S after (\d+) s, submissions started (\d+), finished (\d+)/);
 const stall=row(/no frame begun for (\d+) s \(frame (\d+)\)/);
 const thread=row(/thread (\d+) "larp-relay": CardWait at .*? for (\d+) ms/);
 const drained=row(/pipelines: startup queue drained/);
 assert(Date.parse(drained.at)<Date.parse(stall.at)&&Date.parse(stall.at)<Date.parse(wait.at));
 assert(!/GPU page fault|device removed:|page fault at GPU address|host GPU device removed|Jjamppong camera minute v1/i.test(log));
 const relay=stack.threads.find(t=>t.name==='larp-relay'&&t.id===Number(thread.values[0]));
 const frames=relay.frames.filter(f=>f.module==='Jjamppong.exe').map(f=>stack.hostSymbols[f.rva]);
 assert(frames[0].function.includes('::cardwait::wait')&&frames[1].function.includes('::relay_worker'));
 const counts=rows.flatMap((s,i)=>{
   if(!s.includes('Jjamppong LMB retain v1'))return [];
   const c=Object.fromEntries([...s.matchAll(/([a-z]+)=(\d+)/g)].map(m=>[m[1],Number(m[2])]));
   assert(c.uploads===c.hosts&&c.hosts===c.retired+c.skipped&&c.matched<=c.multi&&c.multi<=c.drains);
   return [{line:i+1,at:s.split(' ')[0],...c}];
 });
 assert(counts.length>=2);
 const observed=rows.filter(s=>s.includes('Jjamppong LMB relay v1 ')).map(fenceSample);
 const elapsed=Date.parse(thread.at)-Number(thread.values[1])-Date.parse(counts.at(-1).at);
 return {trial:20,logSHA256:stack.logSHA256,exit,validBenchmark:false,
   category:'relay-timeout',removalEvidence:'No device removal reason or GPU page fault found in this log',
   drained,stall,thread,wait,relayFrames:frames.slice(0,2),counts,estimatedUnobservedBeforeWaitMs:elapsed,
   fenceSamples:observed,notice:'STARTED and FINISHED are submission counters. The relay fence target is unknown.'};
}
if(import.meta.main)console.log(JSON.stringify(incident(),null,2));
