import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {evaluate} from './lmb-mask-compare.mjs';

test('validate all six closed launches with order reversal, raw timestamps, checks and pinned binaries',()=>{
 const r=evaluate();
 assert.deepEqual(r,JSON.parse(read(join(base,'reports/vram/lmb-mask/three-way/result.json'))));
 assert.equal(r.dispatches,432);
 assert.equal(r.measuredPerInputPerVariant,32);
 const order=r.rounds.map(({a,b})=>a+'-'+b);
 assert.equal(new Set(order).size,6);
 for(const {a,b} of r.rounds){
   assert.notEqual(a,b);
   assert(order.includes(b+'-'+a));
 }
 assert.deepEqual(r.mediansUs.map(c=>[c.stock,c.lmb,c.cut]),[
   [19.18,20.76,10.92],[31.2,32.14,30.68],[30.94,31.94,30.08],[28.22,29.6,26.52]
 ]);
});
