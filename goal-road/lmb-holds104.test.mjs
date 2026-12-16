import test from 'node:test';
import assert from 'node:assert/strict';
import {splitMinute} from './lmb-holds104.mjs';
function example(){
  const names=['armed','begin','right','right_end','left','left_end','done'];
  const events=[5,11,511,521,911,921,1550].map((frame,i)=>({frame,name:names[i]}));
  const window={first:12,last:1511,frames:1500,totalUs:60000000,low1Us:600000,low1Count:15};
  const trace=[...Array(10).fill(60000),...Array(1500).fill(40000),12345];
  return [{events,window},trace];
}
test('frame two starts the trace and whole intervals cover the 60 second minute',()=>{
  const {all,holds,upperFpsFreeTail,remainingMsFreeTail}=splitMinute(...example());
  assert.deepEqual([all.fps,all.low1Fps,all.over50ms,all.within30],[25,25,0,0]);
  assert.deepEqual(holds.map(h=>[h.first,h.last]),[[12,486],[547,886],[947,1511]]);
  assert.equal(upperFpsFreeTail,25.252525);
  assert.equal(remainingMsFreeTail,6.266667);
});
test('moved, reordered or incomplete intervals cannot yield a comparison',()=>{
  for(const mutate of [
    (r,t)=>t.shift(), (r,t)=>t.splice(-2), (r,t)=>{t[36]=0},
    r=>r.events.reverse(), r=>r.events[2].frame=13, r=>r.window.low1Us++,
    r=>r.window.last++,r=>r.window.first--,
  ]){const args=example();mutate(...args);assert.throws(()=>splitMinute(...args))}
});
test('exactly 50 ms is outside the 30 FPS budget but not over 50 ms',()=>{
  const [r,t]=example();
  t[12]=50000;t[13]=30000;t[14]=50001;t[15]=29999;
  r.window.low1Us+=20001;
  const {all}=splitMinute(r,t);
  assert.equal(all.over50ms,1);
  assert.equal(all.within30,2);
});
