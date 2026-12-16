import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {materialKeys,materialFlags,proveMaterial,transform,probeParts} from './lmb-material.mjs';

const source=k=>read(join(base,'bench-lmb-profile/shaders/replace',k+'.compute.hlsl')).toString('utf8');
const reference='f0c91b4d2578f5bf';
const numbers=t=>[...t.matchAll(/\b(\d+)u\b/g)].map(m=>Number(m[1]));

test('all 32 entries match the local material-mask generator, including 28 through 31',()=>{
 const original=source(reference);
 assert.equal(sha(original),'5ed554d028d2cf4402fc2c14aa7c948288b51b3807610e8244208de207224c0a');
 const ref=numbers(original.match(/static const uint MAT_FLAGS\[32\] = \{([^}]+)\};/)[1]);
 assert.equal(ref.length,32);
 assert.deepEqual(ref.slice(28),[262144,8224,0,0]);
 assert.deepEqual(materialFlags,ref);
 assert.equal(new Set(materialKeys).size,5);
 for(const key of materialKeys){
   const src=source(key);
   const proof=proveMaterial(src,key);
   const {table}=probeParts(src,key);
   assert.deepEqual(numbers(table),ref);
   assert.deepEqual(proof.values,ref);
   assert.equal(proof.sourceSHA256,sha(src));
   assert.equal(proof.transformedSHA256,sha(transform(src,key)));
 }
});

test('one exact tree per shader changes, leaving any other conditionals in place',()=>{
 for(const key of materialKeys){
   const src=source(key);
   const {first,last,maskLine,transformed,id,out,bodySHA256}=proveMaterial(src,key);
   const {table,before,after,input,output}=probeParts(src,key);
   const block=src.split('\n').slice(first-1,last).join('\n');
   assert.equal(sha(block),bodySHA256);
   assert.equal(input,id);assert.equal(output,out);
   assert.match(src.split('\n')[maskLine-1],new RegExp('uint '+id+' = 31u & _\\d+;'));
   assert.equal(before.slice(before.indexOf('\n')+1),block);
   assert.match(before.split('\n')[0],/^(uint _\d+ = 0u;|float _\d+ = 0\.0f;)$/);
   assert.equal(block.split('\n')[0].trim(),'uint '+out+';');
   assert.equal((block.match(/\bif \(/g)||[]).length,26);
   assert.doesNotMatch(block,/Wave|Group|Load|Store|Interlocked|Barrier|return/);
   assert.equal(after.trim(),'uint '+out+' = jjam_material_flags['+id+'];');
   assert.equal(table+src.replace(block,after),transformed);
   if(key.startsWith('dbdb'))assert(transformed.includes('_35743 = _18172 ?'));
 }
});

test('reject wrong input, live fallback, changed branch, altered constant or added side effect',()=>{
 const k=materialKeys[0],s=source(k);
 for(const [before,after] of [
   ['uint _702 = 31u & _630;','uint _702 = 63u & _630;'],
   ['uint _704 =','_702 = 64u; uint _704 ='],
   ['if (28u != _702)','if (13u != _702)'],
   ['bool _760 = _752 && _756;','bool _760 = _752 || _756;'],
   [' ? (_760 ? ((_752',' ? (!_760 ? ((_752'],
   ['27u == _702','26u == _702'],
   ['_19532 = 576u;','_19532 = 577u;'],
   ['_19546 = _19545;','_19546 = _19544;'],
   ['_773 = 0u;','_773 = 0u; GroupMemoryBarrierWithGroupSync();'],
   ['_773 = 0u;','_773 = 1u;']
 ]){
   assert(s.includes(before),before);
   assert.throws(()=>transform(s.replace(before,after),k),before);
 }
 assert.throws(()=>transform(s,reference),/unsupported shader/);
 assert.throws(()=>transform(s,materialKeys[1]));
 assert.throws(()=>transform(s+'\n',k),/unexpected shader source/);
 assert.throws(()=>transform(transform(s,k),k));
});
