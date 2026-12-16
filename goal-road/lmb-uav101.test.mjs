import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,screen} from './lmb-uav101.mjs';
const view=(n,tag=true)=>'%'+n+' = call %dx.types.Handle @dx.op.annotateHandle(i32 216, %dx.types.Handle %0, %dx.types.ResourceProperties { i32 '+(tag?20482:4098)+', i32 1033 }) ; resource: '+(tag?'globallycoherent ':'')+'RWTexture2D';
const write='call void @dx.op.textureStore.f32(i32 67, %dx.types.Handle %1)';
const sep='call void @dx.op.barrier(i32 80, i32 9)';
const ir=[view(1),sep,write].join('\n');
test('coherent resource store and explicit group barrier',()=>{
 assert.equal(classify(ir).group,'storeOnly');
 assert.deepEqual(classify(ir).barriers,[9]);
 assert.equal(classify(sep).group,'none');
});
test('separate aliases, loads and atomics',()=>{
 const extra=k=>classify(ir+'\n'+view(10,false)+'\ncall void @dx.op.'+k+'(i32 1, %dx.types.Handle %10)');
 assert.equal(extra('bufferLoad').group,'mixed');
 assert.equal(extra('bufferStore').group,'storeOnly');
 assert.equal(classify(ir.replace('textureStore','atomicBinOp')).group,'atomic');
 assert.equal(classify(ir.replace('textureStore','bufferLoad')).group,'readOrUnknown');
});
test('unsupported use or mismatch cannot qualify',()=>{
 assert.equal(classify(ir+'\ncall void @unseen(%dx.types.Handle %1)').group,'readOrUnknown');
 assert.equal(classify(ir.replace('i32 80','i32 90')).group,'unknown');
 assert.throws(()=>classify(ir.replace('20482','4098')));
});
test('do not double count or infer savings',()=>{
 const row={id:'0'.repeat(16),byRun:Array(7).fill(0.25),ir};
 const result=screen([row]);
 assert.equal(result.groups.storeOnly.min,0.25);
 assert.equal(result.speedup,null);
 assert.throws(()=>screen([row,row]));
 assert.throws(()=>screen([{...row,byRun:[]}]));
});
