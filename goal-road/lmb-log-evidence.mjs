// Standalone log checks for offline review. No controller or capture dependencies.
import assert from 'node:assert/strict';
const u=n=>Number.isSafeInteger(n)&&n>=0;
const cols='through dedicated eligible looks invalid over streak max_streak cooldown candidates would_trim system used max_over'.split(' ');
// Flight and residency carry UTC stamps with sub-millisecond precision.
function pagingTime(stamp){
 const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(stamp);
 assert(m,'invalid paging timestamp');
 const t=Date.parse(m[1]+'Z');
 assert(Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===m[1]);
 return BigInt(t)*1000000n+BigInt((m[2]??'').padEnd(9,'0'));
}
export function parseLmb(text){
 let seenPaging=false;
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
     assert(!seenPaging,'duplicate paging observation');
     seenPaging=true;
     const b=/^(\S+Z)\s+WARN\s+larp_gpu::residency: Jjamppong LMB paging v1 target=3545 state=sampled enqueued=(0|[1-9]\d*) waits=(0|[1-9]\d*) published=0 seen=0 matched=0 reached=0 behind=0 invalid=0 truncated=0 ordinal=0 wanted=0 done=0$/.exec(line);
     assert(b&&Number.isFinite(Date.parse(b[1]))&&u(+b[2])&&u(+b[3])&&+b[3]<=+b[2],'invalid paging observation');
     // waits is a cumulative queue serial, not an outstanding fence count.
     // Require independent corroboration at the exact boot submission.
     if(b[3]!=='0'){
       const flight=text.split(/\r?\n/).filter(x=>x.includes('Jjamppong flight v1 why=boot q=0 target=3545 id=3545 '));
       const m=/^(\S+Z)\s+INFO\s+larp_gpu::host::flight40: Jjamppong flight v1 why=boot q=0 target=3545 id=3545 frame=\d+ started=\d+ finished=\d+ kind=\d+ lists=\d+ runs=\d+ ordinal=\d+ copy=\d+ other=\d+ enqueued=(\d+) waits=([1-9]\d*) pending=0$/.exec(flight[0]);
       const elapsed=m&&pagingTime(b[1])-pagingTime(m[1]);
       assert(flight.length===1&&m&&m[2]===b[2]&&m[3]===b[3]&&+m[2]>0&&elapsed>=0n&&elapsed<=10000000n,
         'paging serial requires an idle boot queue with matching counters');
     }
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
