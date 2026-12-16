// Fixed boundaries on the elapsed clock, not on frame number or GPU report time.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {scatterReport} from './lmb-scatter-review.mjs';
import {location} from './pilot-review.mjs';
import {compareFrames} from './camera-shift.mjs';
import {sha} from './shadow-local.mjs';
import {stats} from './pilot-pair.mjs';
const dir=join(base,'reports/vram/lmb-profile');
const round=x=>Number(x.toFixed(6));
export function splitMinute(values){
 const total=stats(values,60);
 assert(total.totalUs>=60e6&&total.totalUs-values.at(-1)<60e6,'not the first full minute');
 const byTime=Array.from({length:6},()=>[]);
 let clock=0;
 for(const dt of values){
   byTime[Math.floor(clock/1e7)].push(dt);clock+=dt;
 }
 assert.deepEqual(byTime.flat(),values);
 const slowest=values.toSorted((a,b)=>b-a).slice(0,total.low1Count);
 const tailFloor=slowest.at(-1);
 assert(tailFloor>0&&total.low1Count>=1);
 let tied=total.low1Count-values.filter(x=>x>tailFloor).length;
 const slices=byTime.map((list,i)=>{
   const v=stats(list,60);
   assert(v.frames>=100);
   let inFullMinuteTail=0;
   for(const dt of list){
     if(dt>tailFloor)inFullMinuteTail++;
     if(dt===tailFloor&&tied){tied--;inFullMinuteTail++}
   }
   const {frames,totalUs,fps,low1Fps,low1Count,meanMs,p99ms,maxMs}=v;
   return {startSecond:i*10,frames,totalUs,fps,low1Fps,low1Count,meanMs,p99ms,maxMs,inFullMinuteTail};
 });
 assert.equal(slices.reduce((s,g)=>s+g.inFullMinuteTail,0),total.low1Count);
 return {total,slices,over33:values.filter(us=>us*30>1e6).length,
   within60:values.filter(us=>us*60<=1e6).length};
}
function evidence(m){
 const {run,folder,frames,arm}=location(m.id);
 const raw=read(join(run,'frametimes.us'));assert.equal(sha(raw),m.cache.framesSHA256);
 const {first,last}=m.window;
 const dt=raw.toString().trimEnd().split(/\r?\n/).slice(first-2,last-1).map(Number);
 const result=splitMinute(dt);
 assert.equal(result.total.fps,m.window.fps);
 assert.equal(result.total.low1Fps,m.low1Fps);
 const marker=JSON.parse(read(join(folder,'minute-'+arm+'.json')));
 assert(marker.id===m.id&&marker.frame<first);
 const path=join(frames,'frame-'+marker.frame+'.png');
 assert.equal(sha(read(path)),marker.digest);
 return {path,report:{id:m.id,picture:marker.digest,first,last,...result}};
}
export async function windows(){
 const pair=await scatterReport(29);
 assert.deepEqual(pair,JSON.parse(read(join(dir,'scatter-d-28.json'))));
 const a=evidence(pair.control),b=evidence(pair.trial);
 const alignment={};
 for(const axis of ['x','y']){
   const {files,action}=await compareFrames([a.path,a.path,b.path],axis);
   assert.deepEqual(files.map(f=>f.sha256),[a.report.picture,a.report.picture,b.report.picture]);
   const {direction,medianX4kPx,medianY4kPx,agree,matches}=action;
   alignment[axis]={direction,medianPx:axis==='x'?medianX4kPx:medianY4kPx,agree,matches};
 }
 const slices=b.report.slices.map((x,i)=>{
   const y=a.report.slices[i];
   return {startSecond:x.startSecond,meanFpsDelta:round(x.fps-y.fps),low1FpsDelta:round(x.low1Fps-y.low1Fps),
     meanMsDelta:round(x.meanMs-y.meanMs),p99msDelta:round(x.p99ms-y.p99ms)};
 });
 return {scope:'Scatter 28 minus original 29, single runs on same drive. Group by interval start. The last interval crosses 60s. Equal tail ties assigned in time order. Slices are not independent experiments. Camera alignment uses the final still before timing.',
   alignment,control:a.report,trial:b.report,slices};
}
if(import.meta.main){
 const [op,...args]=process.argv.slice(2);
 assert(!args.length&&['write','verify'].includes(op));
 const report=await windows(),out=join(dir,'scatter-windows.json');
 if(op==='write')fresh(out,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(out)),report);
 console.table(report.slices);console.log(report.alignment);
}
