import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {checkGapPair,summarizeCopies} from './lmb-gap-copies.mjs';

function fixture(){
  const first=17,last=616,values=Array(659).fill(100_000);
  values[last-2]=110_000;
  const dt=values.slice(first-2,last-1),start=Date.UTC(2026,11,16);
  const window={first,last,frames:dt.length,totalUs:60_010_000,traceHash:sha(dt.join('\n')+'\n'),
    startUtc:new Date(start).toISOString(),endUtc:new Date(start+60_010).toISOString()};
  const lines=[];
  let through=0;
  for(let i=1;i<=66;i++){
    const count=i===4?12:i===5?8:10;
    through+=count;
    const when=start+(through-first+1)*100+(through>=last?10:0);
    const marker=new Date(when).toISOString()+'  INFO larp_gpu::';
    const sends=i===4?3:i===2?6:1;
    lines.push(marker+'visual: capture: render interval totals frames='+count+' pending=0 dropped_count=0 indirect_count=0',
      marker+"heapfeed: the fed graphics heap's copies by where they lie (LARP_CARD_TIMES), per frame: "+sends+
      '.0 sends of '+(sends+4)+'.0 copies; sorted by where they go in their send, each against the furthest byte those before it reach: '+
      '0.0 begin before it, 1.0 at it (0.0 of them with their upload pieces touching too), 1.0 within 64 bytes behind it (20 bytes between), '+
      '1.0 within 4096 (2.5 KB between), 1.0 further; the first of each send and those further make '+(sends+1)+'.0 blocks');
  }
  return {lines,values,window};
}
const summarize=({lines,values,window})=>summarizeCopies(lines.join('\n')+'\n',values,window);

test('whole reports are weighted by actual denominator, aligned estimate uses partial edges',()=>{
  const x=summarize(fixture());
  assert.deepEqual([x.complete.first,x.complete.last,x.complete.frames,x.complete.packets],[21,610,590,59]);
  assert.deepEqual([x.complete.excludedFirstFrames,x.complete.excludedLastFrames],[4,6]);
  const c=x.complete.perFrame;
  assert.equal(c.sends,+(1+24/590).toFixed(6));
  assert.equal(c.copies,+(5+24/590).toFixed(6));
  assert.equal(c.blocks,+(2+24/590).toFixed(6));
  assert(c.gaps2049to4096Min>0&&c.gaps2049to4096Max<=1.05);
  assert.equal(x.estimated60s.packets,61);
  assert.equal(x.estimated60s.frames,+(600-1/11).toFixed(6));
  assert.equal(x.estimated60s.perFrame.sends,+(1+44/(600-1/11)).toFixed(6));
  assert.equal(x.maxAbsClockErrorMs,0);
});

test('render events are packet totals and pending is a gauge, not lost Presents',()=>{
  const v=fixture();
  for(const i of [6,8])v.lines[i]=v.lines[i].replace('pending=0 dropped_count=0 indirect_count=0',
    'pending=2 dropped_count=3 indirect_count=1');
  const x=summarize(v);
  assert.deepEqual(x.complete.renderCounters,{peakPending:2,droppedCount:6,indirectCount:2});
  assert.equal(x.complete.frames,590);
});

test('missing counters, malformed packets or disagreeing clocks reject the run',()=>{
  for(const edit of [
    a=>a.splice(7,1),a=>a.splice(7,0,a[7]),a=>a.splice(6,2),
    a=>a[7]=a[7].replace('7.0 copies','9.0 copies'),
    a=>a[7]=a[7].replace('2.5 KB','5.9 KB'),
    a=>a[7]=a[7].replace('20 bytes','0 bytes'),
    a=>a[7]=a[7].replace('4.0 blocks','8.0 blocks'),
    a=>a[6]=a[6].replace('pending=0','pending=-1'),
    a=>a[6]=a[6].replace('dropped_count=0','unknown=1'),
    a=>a[7]=a[7].replace('.600Z','.800Z'),
    a=>a.splice(122)
  ]){
    const v=fixture();
    edit(v.lines);
    assert.throws(()=>summarize(v),edit.toString());
  }
});

test('frame attribution requires the reviewed first full minute and matching trace',()=>{
  for(const edit of [
    v=>v.window.first++,v=>v.window.last++,v=>v.window.totalUs--,v=>v.values[31]++,
    v=>v.window.endUtc=v.window.startUtc,v=>v.values.splice(0,70)
  ]){
    const v=fixture();
    edit(v);
    assert.throws(()=>summarize(v));
  }
});

test('closed 46 replay uses only complete packets and pins the per-trial change',()=>{
  const {req,run}=location('lmb-pad-46');
  const review=JSON.parse(read(join(base,'reports/vram/lmb-refit46/review-46.json')));
  const log=read(join(run,'play.log.err')),trace=read(join(run,'frametimes.us'));
  assert.equal(sha(log),review.logHash);
  const x=summarizeCopies(log.toString(),trace.toString().trimEnd().split(/\r?\n/).map(Number),review.window);
  assert.deepEqual([x.complete.first,x.complete.last,x.complete.frames,x.complete.packets],[4265,6332,2068,59]);
  assert(x.complete.perFrame.copies>450&&x.complete.perFrame.copies<475);
  assert(x.maxAbsClockErrorMs<5);
  const changed={...req,balance:'lmb-pad-49',memory:{...req.memory,LARP_HEAP_GAP:'4096'}};
  checkGapPair(req,changed);
  assert.throws(()=>checkGapPair(req,{...changed,sha256:'unverified'}));
  assert.throws(()=>checkGapPair(req,{...changed,memory:{...changed.memory,LARP_HEAP_GAP:'2048'}}));
  assert.throws(()=>checkGapPair(req,{...changed,memory:{...changed.memory,LARP_HEAP_DIRECT:'1'}}));
});
