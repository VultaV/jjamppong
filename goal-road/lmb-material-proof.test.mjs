import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
import {lab,selected} from './lmb-material-compile.mjs';
import {validateRows,cpuOutput} from './lmb-material-probe.mjs';
import {normalizedCalls} from './lmb-material-shape.mjs';
test('all 20 material variants screened for extra reads, only the two plain tables selected',()=>{
 const choices=JSON.parse(read(join(lab,'shapes.json')));
 assert.equal(choices.length,20);
 assert.deepEqual(choices.filter(s=>s.same&&s.slot==='after').map(s=>s.key),selected);
 assert(choices.filter(s=>!s.same).every(s=>s.loads>0));
 for(const key of selected){
   const all=choices.filter(s=>s.key===key);
   assert(all.length===4&&all.every(s=>s.same&&s.loads===0));
   assert.equal(all[0].ops,Math.min(...all.map(r=>r.ops)));
 }
 const x='  %1 = call i32 @dx.op.rawBufferLoad.i32(i32 139, i32 4)\n';
 assert.deepEqual(normalizedCalls(x),normalizedCalls(x+'  %5 = call i32 @dx.op.annotateHandle(i32 216)\n'));
 assert.notDeepEqual(normalizedCalls(x),normalizedCalls(x.replace('i32 4','i32 5')));
});
test('360 closed dispatches have complete coverage and match independent CPU output, including guard bands',()=>{
 const folder=join(lab,'probe'),report=JSON.parse(read(join(folder,'result.json')));
 assert.equal(report.rows.length,5);
 for(let k=0;k<4;k++)assert.equal(cpuOutput(k).counts.reduce((s,n)=>s+n,0),65536);
 for(const {key,proof,...expected} of report.rows){
   const rows=read(join(folder,key+'.ndjson')).toString().trim().split(/\r?\n/).map(JSON.parse);
   const luid=expected.adapter.luid;
   assert.deepEqual(validateRows(rows,luid),expected);
   for(const q of rows.slice(1,19))q.hash='deadbeef';
   assert.throws(()=>validateRows(rows,luid));
 }
});
