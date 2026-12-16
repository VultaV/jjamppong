import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read,base} from './vram-package.mjs';
import {selected} from './lmb-zero.mjs';
import {proof,zeroPackage} from './lmb-zero-pack.mjs';
const src=join(base,'reports/vram/lmb-zero');
const a=JSON.parse(read(join(src,'proof-0.json'))),b=JSON.parse(read(join(src,'proof-1.json')));
test('zero guard IDs match final shadow, spatial, temporal and gather additions',()=>{
 const s=read(join(base,'reports/vram/lmb-compare/42e1644/crates/larp-shader/src/emit/by_hash.rs')).toString();
 const ids=s.split('const SOUND_LEGACY_MULS:')[1].split('];')[0].matchAll(/0x([a-f0-9]{16})/g);
 assert.deepEqual([...ids].slice(-8).map(m=>m[1]),selected);
 assert.equal(proof(a,b).filter(r=>r.changed).length,8);
});
test('reject wrong inputs, unchanged compiled output, changed negative and stray keys',()=>{
 for(const [index,over] of [[0,{present:false}],[4,{container:a[4].id+'a'.repeat(48)}],[1,{dxil:a[1].dxil}],
   [8,{dxil:b[0].dxil}],[8,{rules:b[0].rules}],[2,{rules:a[2].rules}],[5,{bytes:42}]]){
   const changed=structuredClone(b);
   Object.assign(changed[index],over);
   assert.throws(()=>proof(a,changed));
 }
});
test('the 22nd folder is a certified one-shader delta',()=>{
 assert.equal(zeroPackage().receipt,'7cf98cc60871dfa89d7bdc323651dae173a7cc53d44cc31ac4bf88f278ffcef9');
});
