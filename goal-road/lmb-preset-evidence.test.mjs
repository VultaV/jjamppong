import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {parsePreset,fromLog,evidence} from './lmb-preset-evidence.mjs';
import {plan} from './lmb-camera-stages.mjs';
test('PS5 Pro launcher preset changed three shadow fields; other unlogged qualities remain unknown',()=>{
 const v=evidence();
 assert.deepEqual(v,JSON.parse(read(join(base,'reports/vram/lmb-compare/preset-38.json'))));
 assert.deepEqual(v.delta.map(r=>[r.key,r.from,r.to]),[
   ['directional_shadow_quality','medium','high'],['local_shadow_quality','low','high'],['shadow_soft_shadows','low','high']]);
 assert.deepEqual(v.matrix[0].firstApplied,Array(4).fill('high'));
 assert.equal(v.matrix.filter(r=>r.firstApplied.every(x=>x===null)).length,19);
 assert.throws(()=>parsePreset('key=on\nkey=on'));
 assert.throws(()=>fromLog('rt_directional_shadows high'));
});
test('all 24 stage pairs use the frame directly preceding the numbered QA input, including rejected pairs',()=>{
 const {records}=JSON.parse(read(join(base,'reports/vram/lmb-material/camera.json')));
 assert.equal(records.length,24);
 for(const n of [31,32,37,38]){
   const a=plan(29),b=plan(n);
   const actual=records.filter(r=>r.to===b.id);
   assert.deepEqual(actual.map(r=>r.trial.frame),b.phases.map(p=>p.frame));
   assert.deepEqual(actual.map(r=>r.ref.frame),a.phases.map(p=>p.frame));
   for(const item of actual)assert(item.status==='rejected'&&item.detail===null);
 }
});
