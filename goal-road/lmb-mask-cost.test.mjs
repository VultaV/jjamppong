import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,disassemble,report} from './lmb-mask-cost.mjs';
test('b1eb early path already bypasses texture taps but retains a workgroup dependency',()=>{
 const {source,dxil,trials}=report();
 assert.deepEqual([source.group,source.wave,source.recordIndicesPerGroup],[64,32,1]);
 assert.equal(dxil.staticLoadSites,56);
 assert.deepEqual(dxil.early.instructions,[978,979]);
 assert.deepEqual(dxil.early.textureLoads,[0,0]);
 assert.deepEqual(dxil.early.sync,[1,1]);
 assert.deepEqual(dxil.early.ldsWrites,[1,1]);
 assert.deepEqual(dxil.other.textureLoads,[16,48]);
 assert.deepEqual(dxil.other.ldsReads,[0,8]);
 assert.deepEqual(trials.map(t=>[t.frames,t.b1ebMs,t.fivePassMs]),[
   [1974,0.236465,1.639606],[1480,0.501868,3.293761]]);
});
test('reject changed predicate, missing group sync, broken CFG and lost SSA guard',()=>{
 const ir=disassemble();
 for(const pair of [['%669 = icmp eq','%669 = icmp ne'],
     ['call void @dx.op.barrier(', 'call void @missing('],
     ['br i1 %669, label %821','br i1 %669, label %797'],
     ['%805 = xor i1 %669, true','%805 = xor i1 %669, false']]){
   const bad=ir.replace(...pair);
   assert.notEqual(bad,ir);
   assert.throws(()=>analyze(bad));
 }
});
