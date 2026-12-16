import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Script} from 'node:vm';
import {base,read} from './vram-package.mjs';
const dir=join(base,'reports/vram/lmb-profile');
test('29/33 closed trace retains all reports and an explicit scene rejection',()=>{
 const result=JSON.parse(read(join(dir,'wave-29-33.json')));
 const {control:a,trial:b,scene,deltas}=result;
 assert.deepEqual([a.id,b.id],['lmb-pad-29','lmb-pad-33']);
 assert.equal(scene.status,'rejected');
 assert.equal(scene.detail,null);
 assert.deepEqual([a.frames,b.frames],[2116,2146]);
 assert.notEqual(a.shader.sha,b.shader.sha);
 for(const [r,frames] of [[a,1974],[b,1981]]){
   assert.equal(r.series.length,11);
   assert.equal(r.series.reduce((s,v)=>s+v.frames,0),frames);
   assert(Math.abs(r.series.reduce((s,v)=>s+v.frames*v.ms,0)/frames-r.summary.shadow)<=1e-6);
 }
 assert(a.summary.min<b.summary.max&&b.summary.min<a.summary.max);
 assert.deepEqual([deltas.fps,deltas.low,deltas.shadow],[0.497,0.186989,-0.012573]);
});
test('33 chart rebuilds from the two original runs and offline audit',()=>{
 const page=read(join(dir,'frames-29-33.html'));
 for(const label of ['기존 그림자 연산','그림자 8레인 연산','35.75','33.29','29차와 33차'])assert(page.includes(label));
 const scripts=[...page.toString().matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert(scripts.length>0);
 for(const [,src] of scripts)new Script(src);
 assert.deepEqual(execFileSync(process.execPath,[join(import.meta.dirname,'lmb-frames-view.mjs'),'29','33'],{windowsHide:true,timeout:90000}),page);
});

