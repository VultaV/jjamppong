import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {read} from './vram-package.mjs';
import {disassemble} from './lmb-mask-cost.mjs';
import {transform,auditIR,study,lab,source} from './lmb-mask-cut.mjs';

test('b1eb source round-trips all active operations, with the original store and shared publication',()=>{
 const src=read(source),{bytes,variables}=transform(src);
 assert(bytes.equals(read(join(lab,'after.hlsl'))));
 assert.equal(variables.length,13);
 assert.throws(()=>transform(Buffer.concat([src,Buffer.from('\n')])),/unexpected source/);
 const s=bytes.toString();
 const order=['if (_925)','heap_RWTexture2D_float4(min(tl_1_288','uint _4852 = _1052;',
   '[branch] if (_1102)','_4852 = _1102 ?','xch[_335] = _4852;','GroupMemoryBarrierWithGroupSync();',
   '[branch] if (!_1102) return;','_4941 = xch[_4937];','if (_1102)\n    {\n        heap_RWTexture2D_float4'];
 let prev=-1;
 for(const token of order){const i=s.indexOf(token,prev+1);assert(i>prev,token);prev=i;}
 assert.equal(s.match(/GroupMemoryBarrierWithGroupSync/g).length,1);
});
test('candidate matches the installed baseline ABI, DXIL intrinsic order and two stores',()=>{
 const r=study();
 assert.deepEqual(r.before.abi,r.after.abi);
 assert.equal(r.before.intrinsicSequence,r.after.intrinsicSequence);
 assert.deepEqual([r.before.instructions,r.after.instructions],[3702,3695]);
 assert.deepEqual([r.after.textureStores,r.after.textureLoads,r.after.barriers],[2,65,1]);
 assert.deepEqual(r.early.before.instructions,[978,979]);
 assert.deepEqual(r.early.after,{instructions:22,phis:17,textureLoads:0,textureStores:0,ldsReads:0,ldsWrites:1,sync:1});
});
test('reject altered first store, mixed-lane value, bypassed sync, pre-barrier store or active-path loss',()=>{
 const old=disassemble(); // checks the SDK hash
 const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
 const ir=execFileSync(join(sdk,'dxc.exe'),['-dumpbin',join(lab,'after.dxil')],
   {cwd:sdk,encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:4<<20}).replaceAll('\r','').trim();
 for(const pair of [
   ['i32 %789, i32 %788, i32 undef','i32 %789, i32 %789, i32 undef'],
   ['%3543 = phi i32 [ %778,','%3543 = phi i32 [ 0,'],
   ['br label %3531','br label %3690'],
   ['call void @dx.op.barrier(i32 80, i32 9)','call void @dx.op.barrier(i32 80, i32 8)'],
   ['%3532 = phi i1 [ false,','%3532 = phi i1 [ true,'],
   ['%795 = xor i1 %669, true','%795 = xor i1 %669, false'],
   ['%795 = xor i1','store i32 %778, i32 addrspace(3)* %3549\n  %795 = xor i1']
 ]){
   const bad=ir.replace(...pair);
   assert.notEqual(bad,ir,pair[0]);
   assert.throws(()=>auditIR(old,bad),pair[0]);
 }
});
