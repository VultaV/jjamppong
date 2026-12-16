// Same tail as larp-gpu overlay/perf.rs. Use integer interval sums for thresholds.
// These two local floors are independent of the PortWatch score.
import assert from 'node:assert/strict';

export const lowFloor=Object.freeze({30:25,60:50});
export function pacing(us,cap){
 assert([30,60].includes(cap));
 assert(Array.isArray(us)&&us.length>0);
 let totalUs=0;
 for(const dt of us){
   assert(Number.isInteger(dt)&&dt>0&&dt<=0xffffffff);
   totalUs+=dt;
 }
 assert(Number.isSafeInteger(totalUs*cap));
 const avgPass=us.length*1e6>=cap*totalUs;
 const minimum=lowFloor[cap];
 const sorted=us.toSorted((a,b)=>b-a);
 const count=us.length<100?0:Math.ceil(us.length/100);
 const tailUs=sorted.slice(0,count).reduce((a,b)=>a+b,0);
 const lowPass=count?count*1e6>=minimum*tailUs:null;
 return {targetFps:cap,minLow1Fps:minimum,totalUs,low1Count:count,low1Us:count?tailUs:null,
   low1Fps:count?Number((count*1e6/tailUs).toFixed(6)):null,
   averageMeetsTarget:avgPass,low1MeetsTarget:lowPass,
   bothRatesMet:lowPass===null?null:avgPass&&lowPass};
}

// Present #1 establishes the epoch. First complete frame interval ends at #2.
export function minuteEnd(frames,first){
 assert(Number.isSafeInteger(first)&&first>=2);
 let elapsed=0;
 for(let k=first-2;k<frames.length;k++){
   assert(Number.isInteger(frames[k])&&frames[k]>0&&frames[k]<=0xffffffff);
   elapsed+=frames[k];
   if(elapsed>=60e6)return k+2;
 }
 throw new Error('incomplete 60-second window');
}

export function slowFrames(values,range,captures){
 const {first,last,low1Count,low1Us}=range;
 assert(first>=2&&last>=first&&last<=values.length+1&&low1Count>0);
 const tail=values.slice(first-2,last-1).map((us,i)=>({frame:first+i,us}))
  .sort((a,b)=>b.us-a.us).slice(0,low1Count);
 assert.equal(tail.reduce((n,x)=>n+x.us,0),low1Us);
 return tail.map(({frame,us})=>({frame,us,
   captureOffset:[0,1,-1,2,-2].find(k=>captures.has(frame-k))??null}));
}
