import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Script} from 'node:vm';
import {base,read} from './vram-package.mjs';
const dir=join(base,'reports/vram/lmb-profile');
test('29/37 closed trace retains all reports and an explicit scene rejection',()=>{
 const result=JSON.parse(read(join(dir,'mask-29-37.json')));
 const {control:a,trial:b,scene,deltas}=result;
 assert.deepEqual([a.id,b.id],['lmb-pad-29','lmb-pad-37']);
 assert.equal(scene.status,'rejected');
 assert.equal(scene.detail,null);
 assert.deepEqual([a.frames,b.frames],[2116,2131]);
 assert.notEqual(a.shader.sha,b.shader.sha);
 for(const [r,frames] of [[a,1974],[b,1972]]){
   assert.equal(r.series.length,11);
   assert.equal(r.series.reduce((s,v)=>s+v.frames,0),frames);
   assert(Math.abs(r.series.reduce((s,v)=>s+v.frames*v.ms,0)/frames-r.summary.shadow)<=1e-6);
 }
 assert(b.summary.max<a.summary.min);
 assert.deepEqual([deltas.fps,deltas.low,deltas.shadow],[0.25,-0.184604,-0.04716]);
});
test('37 chart rebuilds from the two original runs and offline audit',()=>{
 const page=read(join(dir,'frames-29-37.html'));
 for(const label of ['기존 그림자 연산','그림자 마스크 조기 처리','35.51','32.91','29차와 37차'])assert(page.includes(label));
 const scripts=[...page.toString().matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert(scripts.length>0);
 for(const [,src] of scripts)new Script(src);
 assert.deepEqual(execFileSync(process.execPath,[join(import.meta.dirname,'lmb-frames-view.mjs'),'29','37'],{windowsHide:true,timeout:90000}),page);
});
