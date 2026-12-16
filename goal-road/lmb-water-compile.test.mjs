import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {variant} from '../goal-cone/variant.mjs';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {compileStudy,lab,transform} from './lmb-water-compile.mjs';

const name='1aa247ed3653b616.compute.hlsl';
const original=read(join(base,'bench-lmb-profile/shaders/replace',name));

test('only the slice_lit predicate and the three opening comment lines change',()=>{
  const old=original.toString(),next=transform(original).toString();
  const code=s=>s.slice(s.indexOf('#include'));
  const start=old.indexOf('bool slice_lit('),end=old.indexOf('bool any_slice_lit(');
  const slice=old.slice(start,end);
  assert.equal(slice.match(/if \(w == 0u\) return true;/g)?.length,1);
  assert.equal(code(next),code(old.replace(slice,slice.replace('w == 0u','w != 0u'))));
  const lines=old.split(/\r?\n/),changed=next.split(/\r?\n/).filter((s,i)=>s!==lines[i]);
  assert.equal(changed.length,4);
  assert(changed.slice(0,3).every(l=>l.startsWith('//')));
  assert.match(next,/Skip clear bits and zero words/);
  assert.match(next,/return \(\(bits >> 12u\) & 1u\) != 0u && cell_word\(cells, first \+ 13u\) != 0u;/);
});

test('reject a second application, changed bit 12 offset, binding or counter',()=>{
  assert.throws(()=>transform(transform(original)),/unexpected water source/);
  for(const [from,to] of [['first + 13u','first + 12u'],['t253','t251'],['counters, 32u','counters, 0u']]){
    const changed=Buffer.from(original.toString().replaceAll(from,to));
    assert.throws(()=>transform(changed),/unexpected water source/);
  }
});

test('offline DXIL matches cone before the change and preserves descriptors, loads and writes',()=>{
  const {bin,before,after}=compileStudy();
  assert.equal(bin,'1aa247ed3653b616.compute.dxil');
  assert(read(join(lab,'before',bin)).equals(read(join(variant,bin))));
  assert(read(join(lab,'after',name)).equals(transform(original)));
  assert.equal(sha(read(join(lab,'after',bin))),after.hash);
  assert.notEqual(after.hash,before.hash);
  assert.deepEqual(after.abi,before.abi);
  assert.deepEqual(after.calls,before.calls);
  assert.equal(after.calls['atomicBinOp.i32'],3);
  assert.equal(after.calls['bufferStore.f32'],1);
  assert.equal(after.blocks,before.blocks);
  assert.equal(after.instructions,before.instructions-1);
});
