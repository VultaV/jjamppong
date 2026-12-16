import assert from 'node:assert/strict';
import test from 'node:test';
import {blocks,decode,aggregate} from './lmb-gpu-review.mjs';
const utc=i=>'2026-12-15T19:30:0'+i+'.123456Z';
const window={startUtc:utc(1),endUtc:utc(6)};
function sample(i,n=2){
 const base=utc(i)+'  INFO larp_gpu::';
 const head=base+'jjam_sums: Jjamppong GPU sums v1 queue=';
 return [
   head+'graphics frames='+n+' hz=1000000 kinds=5 stretches=11 total=211 draw=55 compute=112 fsr=20 layer=13 other=11 min_us=25 draw_tail=5 compute_tail=52 fsr_errors=0 entries=compute.abcdef0123456789.60,pixel.0123456789abcdef.50',
   head+'compute frames='+n+' hz=0 kinds=0 stretches=0 total=0 draw=0 compute=0 fsr=0 layer=0 other=0 min_us=25 draw_tail=0 compute_tail=0 fsr_errors=0 entries=-',
   base+"cardzones: the card's time by what ran (LARP_CARD_TIMES), per frame over "+n+" frames: graphics queue "+(0.211/n).toFixed(2)+" ms in 5 kinds, compute queue 0.00 ms in 0 kinds, ..."
 ].join('\n');
}
const text=[1,2,3,4,6].map(i=>sample(i,i===3?1:2)).join('\n');
test('whole intervals, frame weighting, tails and empty compute queue',()=>{
 const {rows,precedingEnd}=blocks(text,window);
 assert.equal(precedingEnd,utc(2));
 assert.deepEqual(rows.map(x=>x.end),[utc(3),utc(4)]);
 const g=aggregate(rows,'graphics');
 assert.equal(g.perFrame.total,0.140667);
 assert.equal(g.entries[0].listedMsPerFrame,0.04);
 assert.equal(g.perFrame.draw_tail,0.003333);
 assert.equal(g.entries[1].framesListed,3);
 assert.equal(aggregate(rows,'compute').perFrame.total,null);
});
test('invalid GPU totals, duplicates and malformed entries cannot establish coverage',()=>{
 const line=sample(3).split('\n')[0];
 for(const [a,b] of [['total=211','total=212'],['draw_tail=5','draw_tail=6'],['.50','.49'],
    ['hz=1000000','hz=0'],['pixel','mystery'],['kinds=5','kinds=20'],['.50','.50,pixel.0123456789abcdef.50'],
    ['total=211','total=9007199254740992']])assert.throws(()=>decode(line.replace(a,b)));
});
test('card and raw tick reports are paired and warnings checked in window',()=>{
 for(const t of [text.split('\n').slice(1).join('\n'),text.replace('0.11 ms','0.30 ms'),
   text.replace('in 5 kinds','in 7 kinds'),text.replace('over 2 frames','over 4 frames'),
   text.replaceAll('fsr_errors=0','fsr_errors=2'),text+'\n'+utc(3)+' WARN FSR timing: timestamp pair unavailable',
   text+'\n'+utc(3)+' WARN Jjamppong LMB relay v1',text+'\n'+sample(7).split('\n')[0]]){
     assert.throws(()=>blocks(t,window));
 }
});
