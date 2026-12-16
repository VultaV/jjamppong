import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Script} from 'node:vm';
import {base,read} from './vram-package.mjs';
const dir=join(base,'reports/vram/lmb-profile');
test('29/38 closed trace retains all reports and an explicit scene rejection',()=>{
 const result=JSON.parse(read(join(dir,'material-29-38.json')));
 const {control:a,trial:b,scene,deltas}=result;
 assert.deepEqual([a.id,b.id],['lmb-pad-29','lmb-pad-38']);
 assert.equal(scene.status,'rejected');
 assert.equal(scene.detail,null);
 assert.deepEqual([a.frames,b.frames],[2116,2128]);
 assert.equal(a.breakdown.length,2);
 for(const [i,r] of a.breakdown.entries())assert.notEqual(r.shader.sha,b.breakdown[i].shader.sha);
 for(const [r,frames] of [[a,1974],[b,1980]]){
   assert.equal(r.series.length,11);
   assert.equal(r.series.reduce((s,v)=>s+v.frames,0),frames);
   assert(Math.abs(r.series.reduce((s,v)=>s+v.frames*v.ms,0)/frames-r.summary.shadow)<=1e-6);
 }
 assert(a.summary.min<b.summary.max&&b.summary.min<a.summary.max);
 assert.deepEqual([deltas.fps,deltas.low,deltas.shadow],[0.202,0.188702,0.00082]);
});
test('38 chart rebuilds from the two original runs and offline audit',()=>{
 const page=read(join(dir,'frames-29-38.html'));
 for(const label of ['기존 그림자 연산','그림자 재질 분류','35.46','33.29','29차와 38차'])assert(page.includes(label));
 const scripts=[...page.toString().matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert(scripts.length>0);
 for(const [,src] of scripts)new Script(src);
 assert.deepEqual(execFileSync(process.execPath,[join(import.meta.dirname,'lmb-frames-view.mjs'),'29','38'],{windowsHide:true,timeout:90000}),page);
});
