import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
import {compileStudy,lab,transform,upperBound} from './lmb-bounded-shift.mjs';

test('unknown addresses, larger clamps and unsupported dword offsets fail closed',()=>{
 const defs=new Map([['_1','min(_0, 2147483584u)'],['_2','min(_0, 2147483584u) >> 2u']]);
 assert.equal(upperBound('(_1 >> 2u) * 4 + 0',defs),2147483584);
 assert.equal(upperBound('(_2 + 2u) * 4 + 0',defs),2147483592);
 for(const expr of ['(_0 >> 2u) * 4','_1 * 4','(_2 + 3u) * 4','(min(_0, 4294967295u) >> 2u) * 4'])
   assert.throws(()=>upperBound(expr,defs),/unbounded/);
});

test('all input shifts including the RT marker fit up to the proven maximum',()=>{
 const legacy=(s,off)=>((s+off)>>>0)<s?off:(s+off)>>>0;
 for(const s of [0,4,8,12,128])for(const off of [0,4,124,2147483584,2147483588,2147483592])
   assert.equal(legacy(s,off),s+off);
 // The original guard is necessary outside this constrained set.
 assert.notEqual(legacy(12,0xfffffffc),(0xfffffffc+12)>>>0);
});

test('read-only study reconstructs the exact shader sources and verifier evidence',()=>{
 const {proof,rows}=compileStudy();
 assert.deepEqual(Object.values(proof).map(p=>p.count),[33,117,171,135]);
 for(const [name,p] of Object.entries(proof)){
   const src=read(join(lab,'before',name)),candidate=read(join(lab,'after',name));
   assert(transform(name,src).bytes.equals(candidate));
   assert.throws(()=>transform(name,candidate),/unexpected source/);
   assert(p.max<=2147483592);
   if(name.endsWith('.hlsl'))assert.equal(candidate.toString().replaceAll('shifted_srv(','shifted('),src.toString());
   else {
     const kept=s=>s.toString().split('\n').filter(l=>/shows_structure|SHIFT_STRUCTURE|view_shifts\.Load|uint shifted\(/.test(l));
     assert.deepEqual(kept(candidate),kept(src));
   }
 }
 for(const {before,after} of rows){
   assert.equal(before.guards,118);assert.equal(after.guards,4);
   assert.equal(before.opSignature,after.opSignature);
   assert.deepEqual(before.abi,after.abi);
 }
});
