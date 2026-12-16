// Offline text evidence only. No shader, executable or frame files are read.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {base,read,fresh} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {sha} from './shadow-local.mjs';

const pins={
 44:['66c06f2027a4e2a18fbfda35248dee28110ee90bd92fed475ff48cf6a073cb5a','ec0e54748dd25c3c57fef23cd4a4e7db310269d13710f07a324337fc2e1db976'],
 49:['542865e0b271153676948f8ed70be148b2bd7829577d56be52ab0074a7a3c7f0','60e2e2a8c03f38d06261cf4d6f1851ed120cef16fac97d9cfeb2970cf05741ee']
};
const hash='b58eb3ca6ee46427';
const only=(items,what)=>{assert.equal(items.length,1,what);return items[0]};

function parse(n,text){
 const lines=text.split(/\r?\n/).map((s,i)=>({s,line:i+1}));
 const pick=str=>only(lines.filter(x=>x.s.includes(str)),str);
 const dred=pick('ERROR larp_gpu::host: Jjamppong removal DRED v1');
 const [,address,gen]=dred.s.match(/page fault at GPU address (0x[\da-f]+); allocations it lies in: none; recently freed allocations it lay in: placed buffer heap CardTilesFixed gen=(\d+) bytes=4194304 \(heap\); breadcrumbs/)??[];
 assert(address&&+gen>0);
 const partial=only([...dred.s.matchAll(/a list stopped at command ([1-9]\d*) of (\d+) \(op (\d+) (\w+)\)/g)],'ambiguous positive progress');
 assert.deepEqual(partial.slice(1),['23','48','5','ExecuteIndirect']);
 assert(dred.s.includes('another list 23/48,'));
 const context=s=>{
   const block=s.match(/a list stopped at command 23 of 48 \(op 5 ExecuteIndirect\), commands 14\.\.28 between its barriers:(.*?); a list stopped at command 0 /);
   assert(block,'missing barrier interval');
   const ops=[...block[1].matchAll(/; command (\d+) \(op (\d+) (\w+)\): ([^;]+)/g)];
   assert.deepEqual(ops.map(m=>m.slice(1,4).join('/')),['19/6/Dispatch','21/6/Dispatch','23/5/ExecuteIndirect','25/5/ExecuteIndirect','27/5/ExecuteIndirect']);
   return ops.map(m=>m[4]);
 };
 assert(context(dred.s).every(s=>s==='no marker'));
 const row=only(lines.filter(x=>x.s.includes('at the removal, submission ')&&x.s.includes('[compute '+hash+']')),'ambiguous pipeline list');
 const m=row.s.match(/ERROR larp_gpu::host: (landing|in the line) at the removal, submission (\d+) \(graphics queue, fence (\d+)\), list (\d+) \((\d+) of (\d+) as they run\): pipelines (\[.*\])$/);
 assert(m,'unexpected flight format');
 const pipelines=JSON.parse(m[7]).map(s=>{const k=/^\[compute ([a-f0-9]{16})\]$/.exec(s);assert(k);return k[1]});
 assert(pipelines.length===15&&pipelines[7]===hash);
 const flight={line:row.line,source:m[1],queue:'graphics',submission:+m[2],fence:+m[3],list:+m[4],ordinal:+m[5],count:+m[6]};
 const detailed=lines.filter(x=>x.s.includes('ERROR larp_gpu::host: host GPU device removed after'));
 let marked=null;
 if(n===44){
   const detail=only(detailed,'missing marker-bearing DRED');
   const first=pick('landing at the removal: 5 flights, oldest first');
   assert(first.s.includes('submissions [8823,')&&flight.source==='landing'&&flight.submission===8823);
   // DRED's list index is the flattened execution order, not the list's local id.
   assert(flight.ordinal===22&&detail.s.includes('list 21 23/48,')&&detail.s.includes('page fault at GPU address '+address+';'));
   const names=context(detail.s);
   assert.deepEqual(names,pipelines.slice(5,10).map((h,i)=>(i<2?'dispatch':'indirect')+' [compute '+h+']'));
   marked={line:detail.line,flattenedList:21,nextCompute:hash,nearby:names};
 }else{
   assert.equal(detailed.length,0);
   assert.equal(flight.source,'in the line');
   assert(pick('ERROR larp_gpu::host: no list for the copy queue; device removed:').s.includes('0x887A0006'));
 }
 const shader=pick('shader replaced hash="'+hash+'" stage="compute"');
 const fingerprint=shader.s.match(/ size=45044 blake3=462893e9970e7b6e vkd3d_hash=dd3ad157cd0e3e9a digest="kept" structure_views=t248=1\/32 t249=1\/16 t250=1\/48 /);
 assert(fingerprint&&shader.line<dred.line);
 const journal=pick('Jjamppong tile v2 start count=');
 const header=/count=(\d+) wrapped=(\d+) missed=(\d+)$/.exec(journal.s);
 assert(header&&+header[2]===0&&+header[3]===(n===44?0:2));
 return {pipelines,record:{trial:n,dredLine:dred.line,address,generation:+gen,loadedLine:shader.line,
   tileRows:+header[1],missed:+header[3],flight,marked,linkedToDred:marked!==null}};
}
export function matchLogs(text44,text49){
 const a=parse(44,text44),b=parse(49,text49);
 assert.deepEqual(a.pipelines,b.pipelines,'different ordered compute pipelines');
 return {runs:[a.record,b.record],orderedCompute:a.pipelines,common:{
   completed:23,recorded:48,next:'ExecuteIndirect',barrierRange:'14..28',dispatch:[19,21],indirect:[23,25,27],
   activeAllocations:0,recentlyFreed:'CardTilesFixed',heapBytes:4194304,
   loggedShader:{hash,size:45044,blake3Prefix:'462893e9970e7b6e',vkd3dHash:'dd3ad157cd0e3e9a',views:['1/32','1/16','1/48']}},
   limits:[
     '44 links the next unfinished command to a named compute pipeline. 49 has the same ordered pipeline list in the queue, but no DRED list binding or marker. Its matching flight is a candidate only.',
     'A breadcrumb does not establish the faulting instruction. A recently freed heap overlap does not establish a stale access. Trial 49 missed two tile events.',
     'These logs cannot attribute either failure to a shader, copy queue, heap gap setting or refit change. Shader identities are log fields only.']};
}
export function audit(){
 const logs=[44,49].map(n=>{
   const {run}=location('lmb-pad-'+n);
   const raw=read(join(run,'play.log.err')),exit=read(join(run,'exit.json'));
   assert.deepEqual([sha(raw),sha(exit)],pins[n]);
   const {code,signal}=JSON.parse(exit);
   assert(code===0x887a0005&&signal===null);
   return raw.toString();
 });
 return {schema:1,sha256LogAndExit:pins,...matchLogs(...logs)};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length,'expected write or verify');
 const path=join(base,'reports/vram/lmb-gap49/pipelines-44-49.json');
 const result=audit(),bytes=Buffer.from(JSON.stringify(result,null,2)+'\n');
 if(op==='write'&&!existsSync(path))fresh(path,bytes);
 assert(read(path).equals(bytes),'pipeline comparison changed');
 console.log(JSON.stringify({op,sha256:sha(bytes),pipelines:result.orderedCompute.length,linked:result.runs.map(r=>r.linkedToDred)}));
}
