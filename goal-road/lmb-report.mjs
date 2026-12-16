// Read-only evidence from one process. Evidence of queued work cannot certify
// a final pixel, and a hypothetical trim counter does not free any resources.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {records} from './pad.mjs';
import {parseDrive} from './drive.mjs';
import {parseWater} from './water-log.mjs';

const u=n=>Number.isSafeInteger(n)&&n>=0;
const cols='through dedicated eligible looks invalid over streak max_streak cooldown candidates would_trim system used max_over'.split(' ');
export function parseLmb(text){
 const budgets=[],discard=[];
 let missed=0;
 for(const line of text.split(/\r?\n/)){
   if(!line.includes('Jjamppong LMB '))continue;
   if(line.includes('Jjamppong LMB buffer ')){
     const b=/^(\S+Z)\s+INFO\s+larp_gpu::host: Jjamppong LMB buffer v1 requested=3 actual=3 width=([1-9]\d*) height=([1-9]\d*) fg=0 xe=false streamline=false$/.exec(line);
     assert(b&&Number.isFinite(Date.parse(b[1]))&&u(+b[2])&&u(+b[3]),'invalid presentation descriptor');
     continue;
   }
   if(line.includes('Jjamppong LMB paging ')){
     const b=/^(\S+Z)\s+WARN\s+larp_gpu::residency: Jjamppong LMB paging v1 target=3545 state=sampled enqueued=(\d+) waits=0 published=0 seen=0 matched=0 reached=0 behind=0 invalid=0 truncated=0 ordinal=0 wanted=0 done=0$/.exec(line);
     assert(b&&Number.isFinite(Date.parse(b[1]))&&u(+b[2]),'invalid paging observation');
     continue;
   }
   if(line.includes('Jjamppong LMB host stripes ')){
     const m=/^(\S+Z)\s+INFO\s+larp_gpu::renderopt: Jjamppong LMB host stripes v1 count=([1-9]\d*) locks=(4096|8192|16384) map=(Mixed|Rotated)\((12|13|14)\)$/.exec(line);
     assert(m&&Number.isFinite(Date.parse(m[1])),'invalid stripe log');
     const [, ,count,locks,policy,bits]=m;
     assert(u(+count)&&+count>4096&&+count<=0xffffffff&&+locks===2**+bits);
     assert((policy==='Mixed'&&+bits===12)||+bits===Math.ceil(Math.log2(Math.min(16384,+count))));
     continue;
   }
   const m=/^(\S+Z)\s+INFO\s+larp_gpu::lmb_(budget|discard): Jjamppong LMB (budget|discard)( unavailable)? v1(?: (.*))?$/.exec(line);
   assert(m&&m[2]===m[3]&&Number.isFinite(Date.parse(m[1])),'unexpected LMB line');
   const [,utc,kind,,unavailable,body]=m;
   if(unavailable){assert(kind==='budget'&&!body);missed++;continue}
   if(kind==='budget'){
     const fields=body.split(' ');
     const row={utc};
     assert.equal(fields.length,cols.length);
     for(const [i,key] of cols.entries()){
       const [name,v,...extra]=fields[i].split('=');
       assert(name===key&&!extra.length);
       if(key==='eligible'){assert(/^(true|false)$/.test(v));row[key]=v==='true'}
       else {assert(/^(0|[1-9]\d*)$/.test(v)&&u(+v));row[key]=+v}
     }
     const prev=budgets.at(-1);
     if(prev)for(const k of ['through','looks','invalid','over','max_streak','candidates','max_over'])assert(row[k]>=prev[k]);
     assert(row.invalid+row.over<=row.looks&&row.streak<=row.max_streak&&row.max_streak<=row.over);
     assert(row.cooldown<=30&&row.would_trim===(row.eligible?row.candidates:0));
     assert(row.eligible===(row.dedicated>=10*2**30&&row.dedicated<=17*2**30));
     assert(row.candidates===0||row.max_streak>=12);
     assert(row.system>0||row.used===0);
     budgets.push(row);
   }else{
     const [,ms,payload]=/^ms=(\d+) cumulative=true rows=(\[.*\])$/.exec(body)??[];
     assert(u(+ms));
     const rows=JSON.parse(payload);assert(Array.isArray(rows)&&rows.length<=33);
     let prev=-1;
     const snapshot={utc,ms:+ms,total:0,whole:0,single:0,ranged:0,uavOnly:0,rtv:0,depthUav:0,multiMip:0,rows};
     for(const row of rows){
       assert(Array.isArray(row)&&row.length===8&&row.every(u)&&row[0]>prev&&row[0]<=32);
       prev=row[0];
       for(const [i,k] of ['whole','single','ranged','uavOnly','rtv','depthUav','multiMip'].entries()){
         snapshot[k]+=row[i+1];assert(u(snapshot[k]));
       }
     }
     snapshot.total=snapshot.whole+snapshot.single+snapshot.ranged;
     assert(u(snapshot.total));
     discard.push(snapshot);
   }
 }
 return {budgets,missed,discard};
}
export function report(buffer){
 const n=buffer.lastIndexOf(10)+1;
 assert(n>0);
 const used=buffer.subarray(0,n),log=used.toString();
 const data=parseLmb(log),w=parseWater(log),state=parseDrive(log);
 const intervals=w.intervals.filter(x=>state.renderReady&&Date.parse(x.utc)-x.elapsed_us/1000>=Date.parse(state.renderReady.at));
 const sum=k=>intervals.reduce((n,x)=>n+x[k],0);
 const duration=sum('elapsed_us');
 return {schema:1,bytes:n,sha256:createHash('sha256').update(used).digest('hex'),
   isolated:log.includes('gameinput::bench: Jjamppong isolated pad v1'),qa:records(log).rows,
   renderReady:state.renderReady??null,window:duration?{seconds:duration/1e6,frames:sum('frames'),
      fps:sum('frames')*1e6/duration,over100ms:sum('over100'),maxMs:Math.max(...intervals.map(x=>x.max_us))/1000}:null,
   ...data,water:w,
   limits:['CPU DISCARD records can overlap water activity without affecting the same texture.',
    'Telemetry-only budget model. No trimming is performed by the model.',
    'All fully post-ready 10s intervals, including loading and captures. No native resolution or performance certification.']};
}
if(import.meta.main){
 const [dir,...extra]=process.argv.slice(2);assert(dir&&!extra.length);
 console.log(JSON.stringify(report(readFileSync(join(dir,'play.log.err'))),null,2));
}
