import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {pacing,minuteEnd,slowFrames} from './pilot-lows.mjs';
import {collect} from './pilot-low-report.mjs';
import {stats} from './pilot-pair.mjs';

test('1% low uses the slowest ceil, independent of P99 and display rounding',()=>{
 const a=Array(99).fill(15000);
 const tiny=pacing(a,60);
 assert.equal(tiny.low1Fps,null);assert.equal(tiny.bothRatesMet,null);
 a.push(50000);
 const s=stats(a,60);
 assert.equal(s.p99ms,15);assert.equal(s.low1Fps,20);assert.equal(s.low1Count,1);
 assert(s.averageMeetsTarget&&!s.low1MeetsTarget&&!s.bothRatesMet);
 a.push(30000);
 assert.equal(pacing(a,30).low1Fps,25);
 assert.equal(pacing(a,30).bothRatesMet,true);
 const b=Array(100).fill(16000);
 b[1]=20000;assert.equal(pacing(b,60).bothRatesMet,true);
 b[1]+=1;assert.equal(pacing(b,60).bothRatesMet,false);
 const c=Array(3000).fill(16667);
 assert.equal(stats(c,60).fps,59.999);
 assert.equal(pacing(c,60).bothRatesMet,false);
 c.fill(16666); c.fill(16667,0,2001);
 assert.equal(stats(c,60).fps,60);
 assert(!pacing(c,60).averageMeetsTarget);
 for(const x of [[],[NaN],[0],[-1],[2.3],[2**32],Array(5)])assert.throws(()=>pacing(x,60));
 assert.throws(()=>pacing(b,59));
});

test('1-based Present indices use complete samples, including the first and last; PNGs remain',()=>{
 const a=[300000,...Array(3000).fill(20000),400000];
 assert.equal(minuteEnd(a,3),3002);
 assert.throws(()=>minuteEnd(a.slice(0,-2),3));
 assert.throws(()=>minuteEnd(a,1));
 a[1]=31000;a[3000]=34000;
 const w={first:3,last:3002,...pacing(a.slice(1,-1),60)};
 const tail=slowFrames(a,w,new Set([3,3001]));
 assert.equal(tail[0].frame,3002);assert.equal(tail[0].captureOffset,1);
 assert.equal(tail[1].frame,3);assert.equal(tail[1].captureOffset,0);
 assert.throws(()=>slowFrames(a,{...w,low1Us:w.low1Us-1},new Set()));
});

test('six closed native/FSR game records reproduce the low report with the original motion checks',async()=>{
 const r=await collect();
 assert.deepEqual(r,JSON.parse(read(join(base,'reports/vram/lmb-qs/lows-6-11.json'))));
 assert.equal(r.rows.length,6);
 for(const row of r.rows){
   assert(row.mixed.totalUs>=60e6&&!row.mixed.bothRatesMet);
   assert.equal(row.mixed.slowSaved,13);
   assert.equal(row.mixed.savedFrames.length,13);
   assert(row.active.tail.every(t=>t.captureOffset===0));
 }
});
