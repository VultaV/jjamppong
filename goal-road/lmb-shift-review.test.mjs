import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Script} from 'node:vm';
import {base,read} from './vram-package.mjs';
const dir=join(base,'reports/vram/lmb-profile');
test('29/35 closed trace retains all reports and an explicit scene rejection',()=>{
 const result=JSON.parse(read(join(dir,'shift-29-35.json')));
 const {control:a,trial:b,scene,deltas}=result;
 assert.deepEqual([a.id,b.id],['lmb-pad-29','lmb-pad-35']);
 assert.equal(scene.status,'rejected');
 assert.equal(scene.detail,null);
 assert.deepEqual([a.frames,b.frames],[2116,2129]);
 assert.equal(a.breakdown.length,3);
 assert.equal(b.breakdown.length,3);
 for(const [i,p] of a.breakdown.entries()){
   const q=b.breakdown[i];
   assert.equal(p.key,q.key);
   assert.notEqual(p.shader.sha,q.shader.sha);
   assert(q.shader.hits.length>0);
 }
 for(const [r,frames] of [[a,1974],[b,1975]]){
   assert.equal(r.series.length,11);
   assert.equal(r.series.reduce((s,v)=>s+v.frames,0),frames);
   assert(Math.abs(r.series.reduce((s,v)=>s+v.frames*v.ms,0)/frames-r.summary.shadow)<=3e-6);
 }
 assert(a.summary.min<b.summary.max&&b.summary.min<a.summary.max);
 assert.deepEqual([deltas.fps,deltas.low,deltas.shadow],[0.211,-0.174851,-0.031301]);
});
test('35 chart rebuilds from the two original runs and offline audit',()=>{
 const page=read(join(dir,'frames-29-35.html'));
 for(const label of ['기존 그림자 연산','그림자 읽기 주소 계산 간소화','35.47','32.92','29차와 35차'])assert(page.includes(label));
 const scripts=[...page.toString().matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert(scripts.length>0);
 for(const [,src] of scripts)new Script(src);
 assert.deepEqual(execFileSync(process.execPath,[join(import.meta.dirname,'lmb-frames-view.mjs'),'29','35'],{windowsHide:true,timeout:90000}),page);
});
