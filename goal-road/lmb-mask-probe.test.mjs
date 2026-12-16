import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {probe,inspectProbe} from './lmb-mask-probe.mjs';

test('four fixed cases, 72 dispatches, exclude first AB of each from timing',()=>{
 const p=probe();
 assert.equal(p.dispatches,72);
 assert.deepEqual(p.cases.map(c=>[c.beforeUs,c.afterUs,c.fasterPairs]),[[19.06,10.98,8],[31.28,30.52,8],[30.72,30.06,8],[28.28,26.48,8]]);
});
test('reject wrong adapter, broken output, order and bad timestamps including warmups',()=>{
 const rows=read(join(base,'reports/vram/lmb-mask/hardware.ndjson')).toString().trim().split(/\r?\n/).map(JSON.parse);
 const {luid}=rows[0];
 assert.throws(()=>inspectProbe(rows,'wrong'));
 assert.throws(()=>inspectProbe(rows.slice(0,-1),luid));
 for(const change of [{n:3},{candidate:1},{case:1},{hash:'deadbeef'},{variation:0},{missing:1},{overrun:1},{changed:1},{ticks:0},{hz:1}]){
   const modified=structuredClone(rows);
   Object.assign(modified[1],change);
   assert.throws(()=>inspectProbe(modified,luid));
 }
});
