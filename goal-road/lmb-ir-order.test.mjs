import {test} from 'node:test';
import assert from 'node:assert/strict';
import {graph,compare} from './lmb-ir-order.mjs';
import {gate} from './lmb-ir-audit.mjs';
import {unpack} from './lmb-ir-pipe.mjs';
import {offloadRoot} from './warm.mjs';
import {join} from 'node:path';
const body=s=>'define void @main() {\n'+s+'\n  ret void\n}\n';
const sample=body([
 '  %1 = call i32 @dx.op.bufferLoad.i32(i32 68, i32 1)',
 '  %2 = call i32 @dx.op.bufferLoad.i32(i32 68, i32 2)',
 '  %3 = add i32 %1, %2',
 '  %4 = call i32 @dx.op.waveReadLaneAt.i32(i32 117, i32 %3, i32 0)',
 '  call void @dx.op.barrier(i32 80, i32 9)',
 '  call void @dx.op.bufferStore.i32(i32 69, i32 %4)',
].join('\n'));
const diff=(x,y)=>compare(graph(x),graph(y));
test('Memory events retain argument identity even with an unchanged opcode sequence',()=>{
 const switched=sample.replace('68, i32 2','68, i32 99').replace('68, i32 1','68, i32 2').replace('68, i32 99','68, i32 1').replace('add i32 %1, %2','add i32 %2, %1');
 assert.equal(diff(sample,switched).match,false);
 assert.equal(diff(sample,sample.replace('%1, %2','%2, %1')).sameOrder,true);
 assert.equal(diff(sample,sample.replace('%1, %2','%2, %1')).match,false);
 assert.equal(diff(sample,sample.replace('add i32','udiv i32')).match,false);
});
test('SSA renaming and duplicating pure integer arithmetic are allowed',()=>{
 const v=sample.replace('%4 =','%7 =').replace('69, i32 %4','69, i32 %7');
 const w=v.replace('  %7 =','  %6 = add i32 %1, %2\n  %7 =').replace('117, i32 %3','117, i32 %6');
 assert(diff(sample,v).match);
 assert(diff(sample,w).match);
});
test('Track barrier flags, wave lanes, implicit resources and module attributes',()=>{
 assert(!diff(sample,sample.replace('80, i32 9','80, i32 1')).match);
 assert(!diff(sample,sample.replace('%3, i32 0','%3, i32 2')).match);
 assert(!diff(sample,sample.replace('69, i32 %4','69, i32 %2')).match);
 assert(!diff(sample,sample+'!x = !{i32 4}\n').match);
 assert.throws(()=>graph(sample.replace('add i32','unhandled i32')));
});
test('Phi cycles terminate and preserve backedge values',()=>{
 const loop=body('  br label %1\n; <label>:1\n  %2 = phi i32 [ 0, %0 ], [ %3, %1 ]\n  %3 = add i32 %2, 1\n  %4 = icmp ult i32 %3, 4\n  br i1 %4, label %1, label %5\n; <label>:5');
 assert(diff(loop,loop).match);
 assert(!diff(loop,loop.replace('%2, 1','%2, 2')).match);
});
test('Unknown, truncated or misaligned packets cannot pass, nor can a missing comparison',()=>{
 assert.throws(()=>unpack(Buffer.alloc(64),{abc:{}}));
 assert.throws(()=>unpack(Buffer.alloc(1),{}));
 assert.equal(gate({driver:null,variants:{}}),false);
 assert.equal(gate({driver:{},variants:{balanced_sink_remat:[{id:'39f0e9aeb156a61c',changed:true,diff:{match:false,checked:12340}}]}}),false);
});
test('Only designated trials use the separate local volume',()=>{
 assert.equal(offloadRoot('lmb-pad-28'),join('D:\\','Jjamppong-QA','lmb-pad-28'));
 assert.equal(offloadRoot('lmb-pad-29'),join('D:\\','Jjamppong-QA','lmb-pad-29'));
 assert.equal(offloadRoot('lmb-pad-30'),join('D:\\','Jjamppong-QA','lmb-pad-30'));
 assert.equal(offloadRoot('lmb-pad-31'),join('D:\\','Jjamppong-QA','lmb-pad-31'));
 assert.equal(offloadRoot('lmb-pad-32'),join('D:\\','Jjamppong-QA','lmb-pad-32'));
 assert.equal(offloadRoot('lmb-pad-33'),join('D:\\','Jjamppong-QA','lmb-pad-33'));
 assert.equal(offloadRoot('lmb-pad-34'),join('D:\\','Jjamppong-QA','lmb-pad-34'));
 assert.equal(offloadRoot('lmb-pad-35'),join('D:\\','Jjamppong-QA','lmb-pad-35'));
 assert.equal(offloadRoot('lmb-pad-36'),join('D:\\','Jjamppong-QA','lmb-pad-36'));
 assert.equal(offloadRoot('lmb-pad-37'),join('D:\\','Jjamppong-QA','lmb-pad-37'));
 assert.equal(offloadRoot('lmb-pad-38'),join('D:\\','Jjamppong-QA','lmb-pad-38'));
 assert.equal(offloadRoot('lmb-pad-39'),join('D:\\','Jjamppong-QA','lmb-pad-39'));
 assert.equal(offloadRoot('lmb-pad-40'),join('D:\\','Jjamppong-QA','lmb-pad-40'));
 assert.equal(offloadRoot('lmb-pad-41'),join('D:\\','Jjamppong-QA','lmb-pad-41'));
 assert.equal(offloadRoot('lmb-pad-42'),join('D:\\','Jjamppong-QA','lmb-pad-42'));
 assert.equal(offloadRoot('lmb-pad-43'),join('D:\\','Jjamppong-QA','lmb-pad-43'));
 assert.equal(offloadRoot('lmb-pad-46'),join('D:\\','Jjamppong-QA','lmb-pad-46'));
 assert.equal(offloadRoot('lmb-pad-47'),join('D:\\','Jjamppong-QA','lmb-pad-47'));
 assert.equal(offloadRoot('lmb-pad-48'),join('D:\\','Jjamppong-QA','lmb-pad-48'));
 assert.equal(offloadRoot('lmb-pad-49'),join('D:\\','Jjamppong-QA','lmb-pad-49'));
 assert.equal(offloadRoot('lmb-pad-45'),join('D:\\','Jjamppong-QA','lmb-pad-45'));
 assert.equal(offloadRoot('lmb-pad-44'),join('D:\\','Jjamppong-QA','lmb-pad-44'));
 for(const id of ['pad-28','lmb-pad-27','water-pad-28','../pad-28','lmb-pad-28/sub','lmb-pad-50'])assert.throws(()=>offloadRoot(id));
});
