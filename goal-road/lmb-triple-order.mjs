// Compare neighboring work, without equating global fence numbers across runs.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read,fresh,base} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {validateTriple,validateFlight} from './pilot-quality.mjs';
import {batches} from './lmb-flight40-events.mjs';

function load(n){
 const {req,run}=location('lmb-pad-'+n);
 assert(n===40?validateFlight(req):validateTriple(req));
 const raw=read(join(run,'play.log.err'));
 const parts=batches(raw.toString(),{presentTagged:n!==40});
 assert(parts.length===(n===40?2:1));
 const {rows,end}=parts[0];
 assert.equal(end.missing,0);assert.equal(end.q,0);
 assert.equal(end.why,n===40?'slow':'boot');
 if(n===40)assert.deepEqual(parts[0],parts[1]);
 else assert.equal(JSON.parse(read(join(run,'exit.json'))).code,0);
 return {n,rows,end,digest:sha(raw)};
}
export function context(rows,i){
 const selected=rows[i];
 assert(selected&&i>=1&&i+1<rows.length);
 return rows.slice(i-1,i+2).map((r,j)=>{
   assert.equal(r.id,selected.id+j-1);
   return {frameOffset:r.frame-selected.frame,issueOffset:r.started-selected.started,
        runs:r.runs,lists:r.lists,ordinal:r.ordinal};
 });
}
export function compare(){
 const prior=load(40),idx=prior.rows.findIndex(r=>r.id===prior.end.target);
 const neighborhood=context(prior.rows,idx);
 const matched=[41,42].map(n=>{
   const {rows,digest,end}=load(n);
   const candidates=rows.slice(1,-1).map((r,j)=>({id:r.id,frame:r.frame,kind:r.kind,
     match:JSON.stringify(context(rows,j+1))===JSON.stringify(neighborhood)}));
   const same=candidates.filter(c=>c.match);
   assert(same.length>0);
   return {n,digest,bootTarget:end.target,bootTargetKind:rows.find(r=>r.id===end.target).kind,
      copies:candidates.filter(c=>c.kind===7).length,candidates,same};
 });
 return {origin:{n:40,digest:prior.digest,target:prior.end.target,neighborhood},matched,
   scope:'Only three consecutive signals in short loading samples. A matching neighborhood does not identify the earlier command, prove the cause, or certify a fix.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length);
 const file=join(base,'reports/vram/lmb-triple/packet-order.json'),result=compare();
 if(op==='write')fresh(file,JSON.stringify(result,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(file)),result);
 console.log(result.matched.map(r=>[r.n,r.copies,r.same.length,r.same.map(c=>c.kind)]));
}
