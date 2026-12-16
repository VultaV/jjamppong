// Read only bounded host-fence diagnostics, preserving the distinction
// between the diagnostic boot sample and a real GPU wait.
import assert from 'node:assert/strict';
const keys='why q target id frame started finished kind lists runs ordinal copy other enqueued waits pending';
const tail='why q target last missing';
const paging='target state enqueued waits published seen matched reached behind invalid truncated ordinal wanted done';
const limit=2n**64n-1n;
function parse(line,schema){
 const entries=line.split(' ').map(s=>s.split('='));
 assert.deepEqual(entries.map(a=>a[0]),schema.split(' '));
 const record={};
 for(const f of entries){
   const [key,value]=f;
   assert.equal(f.length,2);
   if(key==='why') {assert(['boot','slow'].includes(value));record[key]=value;}
   else if(key==='state'){assert(['sampled','busy','poisoned','overflow'].includes(value));record[key]=value;}
   else{
     assert(/^(0|[1-9]\d*)$/.test(value)&&BigInt(value)<=limit);
     if(key==='waits'&&BigInt(value)===limit)record[key]=null;
     else{assert(Number.isSafeInteger(+value));record[key]=+value;}
   }
 }
 return record;
}
export function classify(batch,{presentTagged=false}={}){
 const {rows,end,page}=batch;
 assert(end.q===0||end.q===1);
 assert.equal(page.target,end.target);
 assert(end.target>=1&&end.last>=end.target);
 const a=Math.max(1,end.target-6),b=Math.min(end.last,end.target+6);
 assert.equal(rows.length+end.missing,b-a+1);
 let prior=a-1;
 for(const row of rows){
   assert(row.why===end.why&&row.q===end.q&&row.target===end.target);
   assert(row.id>prior&&row.id<=b&&row.kind>=1&&row.kind<=(presentTagged?7:6));
   if(row.kind===7)assert(row.q===0&&row.lists===1&&row.runs===1&&row.ordinal===0);
   assert(row.started>=row.finished);
   if(row.kind===3||row.kind===5)assert.equal(row.lists,0);
   if(row.kind===2||row.kind===6)assert(row.lists>0);
   prior=row.id;
 }
 assert(page.truncated<=1&&page.seen<=512&&page.matched<=64&&page.matched<=page.seen);
 assert.equal(page.reached+page.behind+page.invalid,page.matched);
 if(page.state==='sampled')assert.equal(page.truncated,Number(page.published>page.seen));
 if(page.behind>0)assert(page.ordinal>0&&page.done<page.wanted&&page.ordinal<=page.waits);
 else assert(page.ordinal===0&&page.wanted===0&&page.done===0);
 const selected=rows.find(r=>r.id===end.target);
 if(!selected||page.state!=='sampled'||selected.waits===null||page.waits===null||page.truncated||page.invalid)
   return 'inconclusive';
 assert(page.waits>=selected.waits);
 if(!page.behind)return 'no-outstanding-page-wait-observed';
 return page.ordinal>selected.waits?'observed-page-wait-postdates-target':'possible-earlier-page-wait';
}
export function batches(log,options){
 const markers=['Jjamppong flight v1 ','Jjamppong flight end v1 ','Jjamppong LMB paging v1 '];
 const result=[];let rows=[],end;
 for(const line of log.split(/\r?\n/)){
   const i=markers.findIndex(s=>line.includes(s));if(i===-1)continue;
   const part=line.split(markers[i]);assert.equal(part.length,2);
   const r=parse(part[1],[keys,tail,paging][i]);
   if(i===0){assert(!end);rows.push(r);}
   if(i===1){assert(!end);end=r;}
   if(i===2){
     assert(end);
     const batch={rows,end,page:r};
     result.push({...batch,classification:classify(batch,options)});
     rows=[];end=undefined;
   }
 }
 assert(!end&&!rows.length,'incomplete diagnostics');
 return result;
}
