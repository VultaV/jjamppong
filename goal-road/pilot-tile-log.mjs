// Match only numeric DRED heap generations. Pool slots and GPU addresses
// cannot disambiguate a recycled allocation. Never infer completion from a plan.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const actions=[null,'take','mapPlan','idle','reuse','cancel','idleNull','deadNull','returning','release',
 'mapSent','nullSent','earlyNull','abandoned','refitConflict'];

export function decodeTiles(log){
 const versions=new Set([...log.matchAll(/Jjamppong tile v(\d+) /g)].map(m=>m[1]));
 if(!versions.size)return {available:false,reason:'not_recorded'};
 assert(versions.size===1&&(versions.has('1')||versions.has('2')),'mixed or unknown journal');
 const prefix=versions.has('2')?'Jjamppong tile v2 ':'Jjamppong tile v1 ';
 const capacity=versions.has('2')?32768:4096;
 const lines=log.split(/\r?\n/).filter(s=>s.includes(prefix)).map(s=>s.slice(s.indexOf(prefix)+prefix.length));
 if(!lines.length)return {available:false,reason:'not_recorded'};
 if(lines.length===1&&lines[0]==='unavailable')return {available:false,reason:'busy'};
 const header=/^start count=(\d+) wrapped=(\d+) missed=(\d+)$/.exec(lines.shift());
 assert(header,'missing start of journal');
 const [count,wrapped,missed]=header.slice(1).map(Number);
 assert([count,wrapped,missed,wrapped+count].every(Number.isSafeInteger)&&count<=capacity&&(!wrapped||count===capacity));
 assert.equal(lines.pop(),'end count='+count,'incomplete tile report');
 const events=[];
 for(const line of lines){
   assert(/^rows=\[[\d,[\] ]+\]$/.test(line)&&line.length<=5000);
   const rows=JSON.parse(line.slice(5));
   assert(rows.length>=1&&rows.length<=12);
   for(const row of rows){
     assert(Array.isArray(row)&&row.length===13&&row.every(n=>Number.isSafeInteger(n)&&n>=0));
     const [seq,us,frame,started,finished,op,a,b,c,d,buffer,chunk,kind]=row;
     const action=actions[op];
     assert(action&&seq===wrapped+events.length+1&&finished<=started);
     const e={seq,us,frame,started,finished,action};
     if(action==='refitConflict'){
       Object.assign(e,{build:a,writer:b,reader:c,bytes:d,buffer,chunk});
     }else if(op===10||op===11){
       assert(row.slice(6).every(x=>x===0));
     }else{
       assert(a>0&&c%65536===0&&d>0&&d%65536===0&&kind<=1);
       Object.assign(e,{generation:a,bytes:d});
       if(action!=='release')Object.assign(e,{slot:b,offset:c});
       if(action!=='release'&&action!=='returning')
         Object.assign(e,{buffer,chunk,kind:kind?'structures':'positions'});
     }
     events.push(e);
   }
 }
 assert.equal(events.length,count);
 return {available:true,wrapped,missed,events};
}
export function correlate(log,generation){
 assert(Number.isSafeInteger(generation)&&generation>0);
 const trace=decodeTiles(log);
 if(!trace.available)return trace;
 const {events,wrapped,missed}=trace;
 const selected=events.filter(r=>r.generation===generation);
 const buffers=new Set(selected.filter(r=>r.kind==='structures').map(r=>r.buffer));
 const conflicts=events.filter(r=>r.action==='refitConflict'&&buffers.has(r.buffer));
 return {available:true,wrapped,missed,generation,selected,conflicts,
   bounds:events.length?[events[0].seq,events.at(-1).seq]:null,
   limits:'CPU observations. A common sparse buffer is not evidence of a GPU access to the same tile. Null and map plans are not fence completions.'};
}
if(import.meta.main){
 assert(process.argv.length===4);
 console.log(JSON.stringify(correlate(readFileSync(process.argv[2],'utf8'),Number(process.argv[3])),null,2));
}
