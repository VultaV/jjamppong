// Partition an already reviewed minute by actual camera events. Frame 2 is
// element 0 of the interval trace. Exclude one second of settling on both
// sides of each motion. Timing alone never proves identical scene contents.
import assert from 'node:assert/strict';
const sum=values=>values.reduce((total,value)=>total+value,0);
const rounded=n=>Number(n.toFixed(6));
function cost(values){
  const frames=values.length,totalUs=sum(values);
  assert(frames>0&&Number.isSafeInteger(totalUs));
  const sorted=values.toSorted((a,b)=>b-a);
  const lowCount=Math.ceil(frames/100),lowUs=sum(sorted.slice(0,lowCount));
  return {frames,totalUs,fps:rounded(1e6*frames/totalUs),meanMs:rounded(totalUs/frames/1000),
    lowCount,lowUs,low1Fps:rounded(1e6*lowCount/lowUs),over50ms:values.filter(u=>u>50000).length,
    within30:values.filter(u=>u*30<=1e6).length};
}
export function splitMinute({events,window:w},trace){
  assert.deepEqual(events.map(e=>e.name),['armed','begin','right','right_end','left','left_end','done']);
  const frames=events.map(e=>e.frame);
  assert(frames.every((f,i)=>Number.isSafeInteger(f)&&f>0&&(!i||f>frames[i-1])));
  assert(w.first===frames[1]+1&&w.last>=frames[5]&&w.last<=frames[6]&&w.last-w.first+1===w.frames);
  const minute=trace.slice(w.first-2,w.last-1);
  assert(minute.length===w.frames&&minute.every(t=>Number.isSafeInteger(t)&&t>0));
  const all=cost(minute);
  assert.equal(all.totalUs,w.totalUs);
  assert(all.totalUs>=60000000&&all.totalUs-minute.at(-1)<60000000);
  assert.equal(all.lowUs,w.low1Us);
  assert.equal(all.lowCount,w.low1Count);
  const offsets=[0];
  for(const time of minute)offsets.push(offsets.at(-1)+time);
  const at=i=>offsets[frames[i]-w.first+1];
  const ranges=[[0,at(2)-1e6],[at(3)+1e6,at(4)-1e6],[at(5)+1e6,all.totalUs]];
  const holds=ranges.map(([from,to])=>{
    const begin=offsets.findIndex(ms=>ms>=from),end=offsets.findLastIndex(ms=>ms<=to);
    assert(begin>=0&&end>begin);
    return {first:w.first+begin,last:w.first+end-1,...cost(minute.slice(begin,end))};
  });
  const optimisticUs=all.totalUs-all.lowUs; // even if the slowest 1% took zero time
  return {all,holds,upperFpsFreeTail:rounded(1e6*all.frames/optimisticUs),
    remainingMsFreeTail:rounded(Math.max(0,optimisticUs/all.frames/1000-1000/30))};
}
