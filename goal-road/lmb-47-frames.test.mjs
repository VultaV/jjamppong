import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {existsSync} from 'node:fs';
import {read} from './vram-package.mjs';
import {dataset,file,html} from './lmb-47-frames.mjs';
test('46/47 output, fixed motion endpoints, all intervals and graph controls',async()=>{
 const data=await dataset(), page=html(data);
 assert.deepEqual(data.runs.map(r=>r.n),[46,47]);
 assert.equal(data.drift.matchedScene,false);
 for(const r of data.runs){
   assert.equal(r.parts.reduce((s,p)=>s+p.totalUs,0),r.w.totalUs);
   assert.equal(r.parts.reduce((s,p)=>s+p.frames,0),r.w.frames);
   for(const x of [r.w.fps,r.w.low1Fps])assert(page.includes(x.toFixed(3)));
 }
 assert.doesNotMatch(page,/https?:|fetch\(|NaN|undefined|<script src/);
 if(existsSync(file))assert(read(file).equals(Buffer.from(page)));
 const buttons=Array.from(page.matchAll(/<button value="(\w+)"/g),m=>({value:m[1],setAttribute(k,v){this[k]=v}}));
 assert.equal(buttons.length,7);
 const ctx=new Proxy({},{get:()=>()=>{}});
 const ids=Object.fromEntries(Array.from(page.matchAll(/ id="(\w+)"/g),m=>[m[1],{}]));
 Object.assign(ids.graph,{clientWidth:360,clientHeight:248,getContext:()=>ctx,getBoundingClientRect:()=>({left:0})});
 const document={getElementById:id=>ids[id],querySelectorAll:()=>buttons};
 const window={devicePixelRatio:2,addEventListener(){}};
 runInNewContext(page.match(/<script>([\s\S]+)<\/script>/)[1],{document,window},{timeout:3000});
 for(const btn of buttons){
   btn.onclick();
   assert.equal(btn['aria-pressed'],'true');
   assert.equal(+ids.cursor.min,Number(btn.value)||0);
   ids.tails.checked=true;ids.tails.onchange();ids.fit.checked=true;ids.fit.onchange();
   ids.graph.onpointermove({clientX:178});
   ids.cursor.value=+ids.cursor.min+1;ids.cursor.oninput();
   assert.equal(ids.stamp.textContent,(+ids.cursor.min+1).toFixed(3)+'초');
   for(const n of [46,47])assert.match(ids['read'+n].textContent,/번 · \d+\.\d{3} ms/);
 }
});
