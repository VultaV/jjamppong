import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {existsSync} from 'node:fs';
import {read} from './vram-package.mjs';
import {bins,dataset,file,guard,html} from './lmb-43-frames.mjs';

test('half-open 10 s bins keep a boundary-spanning interval intact',()=>{
 const t=Array(600).fill(100000);
 t[99]+=11;
 assert.deepEqual(bins(t).map(p=>p.frames),Array(6).fill(100));
 assert.equal(bins(t)[0].totalUs,10000011);
 assert.throws(()=>bins(t.slice(1)));
 assert.throws(()=>bins([...t,100]));
});
test('different RT schemas are checked against the minute review',()=>{
 const samples=[{through:888,reads:110,changed:11,rejected:0}];
 const r={anchors:{mode:'Guard',samples},window:{coveringIntervals:{through:[888]}}};
 const a={rt:{coveringMinute:{intervals:1,reads:110,changed:11,rejected:0}}};
 const b={rt:structuredClone(r.anchors)};
 assert.deepEqual(guard(42,a,r),guard(43,b,r));
 b.rt.samples[0].changed++;
 assert.throws(()=>guard(43,b,r));
 assert.throws(()=>guard(43,a,r));
 a.rt.coveringMinute.reads++;
 assert.throws(()=>guard(42,a,r));
});
test('audited offline HTML, six intervals, cursor and both chart toggles',async()=>{
 const data=await dataset(),page=html(data);
 assert.deepEqual(data.runs.map(r=>r.parts.map(p=>p.frames)),[
   [356,357,357,356,357,356],[354,355,356,353,351,348]]);
 for(const r of data.runs){
   assert.equal(r.parts.reduce((s,p)=>s+p.totalUs,0),r.w.totalUs);
   assert.equal(r.slow.length,22);
   for(const x of [r.w.fps,r.w.low1Fps,r.queue.total,r.queue.compute])assert(page.includes(x.toFixed(3)));
 }
 assert.equal(data.pair.status,'rejected');
 assert.match(page,/캡처 정렬 실패/);
 assert.match(page,/50 FPS 미달/);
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
   for(const n of [42,43])assert.match(ids['read'+n].textContent,/번 · \d+\.\d{3} ms/);
 }
});
