// Only compare protocol-complete passes. Verify the microsecond stream against
// independent 10-second totals. Never pad a missing tail of a live trace.
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location,replay} from './pilot-review.mjs';
import {report} from './lmb-report.mjs';
import {qualityProof} from './pilot-quality.mjs';
import {compareFrames} from './camera-shift.mjs';
import {pacing,minuteEnd,slowFrames} from './pilot-lows.mjs';

const sum=xs=>xs.reduce((a,b)=>a+b,0);
const percentile=(xs,p)=>xs.toSorted((a,b)=>a-b)[Math.ceil(p*xs.length)-1];
const round=x=>Math.round(x*1000)/1000;
const GiB=x=>round(x/2**30);
export function interval(frames,row){
 // First Present establishes the clock, the delta to #2 is line 1.
 const end=row.through-1,begin=end-row.frames;
 assert(Number.isSafeInteger(end)&&Number.isSafeInteger(begin)&&begin>=0&&end<=frames.length&&begin<end);
 const values=frames.slice(begin,end);
 assert(values.every(x=>Number.isSafeInteger(x)&&x>0));
 const rounding=row.elapsed_us-sum(values);
 assert(rounding>=0&&rounding<values.length,'interval drift or frame mismatch');
 assert(Math.max(...values)===row.max_us&&values.filter(x=>x>100000).length===row.over100);
 return values;
}
export function stats(us,cap){
 assert([30,60].includes(cap)&&us.length&&us.every(x=>Number.isSafeInteger(x)&&x>0));
 const elapsed=sum(us),goal=Math.round(1e6/cap);
 return {...pacing(us,cap),frames:us.length,seconds:round(elapsed/1e6),fps:round(us.length*1e6/elapsed),
   meanMs:round(elapsed/us.length/1e3),p50ms:percentile(us,.50)/1e3,p95ms:percentile(us,.95)/1e3,
   p99ms:percentile(us,.99)/1e3,maxMs:Math.max(...us)/1e3,atOrBelowTargetUs:goal,
   shareInBudget:round(us.filter(x=>x<=goal).length/us.length),over50:us.filter(x=>x>50000).length,
   over100:us.filter(x=>x>100000).length};
}
export function span(all,first,last,frames,cap){
 assert(first<=last&&first>1&&last-1<=frames.length);
 const rows=all.filter(r=>r.through>=first&&r.through-r.frames<last);
 assert(rows.length&&rows[0].through-rows[0].frames<first&&rows.at(-1).through>=last);
 for(const [i,r] of rows.entries()){
   if(i)assert.equal(rows[i-1].through+r.frames,r.through,'counter gap');
   assert(r.rt?.tops>0&&r.rt.refused===0&&!!r.cachedMemory&&r.timed);
   interval(frames,r);
 }
 const us=frames.slice(first-2,last-1);
 const begin=Date.parse(rows[0].utc)-sum(frames.slice(first-2,rows[0].through-1))/1e3;
 const startUtc=new Date(begin).toISOString(),endUtc=new Date(begin+sum(us)/1e3).toISOString();
 const f=sum(rows.map(r=>r.frames));
 return {first,last,startUtc,endUtc,...stats(us,cap),traceHash:sha(us.join('\n')+'\n'),
   coveringIntervals:{through:rows.map(r=>r.through),frames:f,
    presentCpuMs:round(sum(rows.map(r=>r.waitsUs.present_us))/1000/f),
    gpuFenceMs:round(sum(rows.map(r=>r.waitsUs.gpu_wait_us))/1000/f),
    psoWaitMs:round(sum(rows.map(r=>r.waitsUs.pso_wait_us))/1000/f),
    minHeadroomGiB:GiB(Math.min(...rows.map(r=>r.cachedMemory.budget-r.cachedMemory.used))),
    maxUsedGiB:GiB(Math.max(...rows.map(r=>r.cachedMemory.used))),
    topsPerFrame:round(sum(rows.map(r=>r.rt.tops))/f),updatesPerFrame:round(sum(rows.map(r=>r.rt.updates))/f)}};
}
export function held(frames,after){
 // Take the same 30 seconds in both runs, starting two seconds after capture.
 let i=after-1,us=0;
 while(us<2e6&&i<frames.length)us+=frames[i++];
 const first=i+2;
 us=0;
 while(us<30e6&&i<frames.length)us+=frames[i++];
 assert(us>=30e6,'short stationary window');
 return [first,i+1];
}
export function sensors(samples,window){
 const rows=samples.filter(x=>Date.parse(x.beginUtc)>=Date.parse(window.startUtc)&&Date.parse(x.endUtc)<=Date.parse(window.endUtc));
 const metric=k=>rows.map(x=>x[k]).filter(x=>Number.isFinite(x));
 const card=metric('dedicatedBytes'),gpu=metric('gpu3dPercent');
 return {samples:rows.length,medianDedicatedGiB:card.length?GiB(percentile(card,.5)):null,
   medianWorkingSetGiB:rows.length?GiB(percentile(metric('residentBytes'),.5)):null,
   medianPrivateGiB:rows.length?GiB(percentile(metric('privateBytes'),.5)):null,
   gpuSamples:gpu.length,gpu3dMean:gpu.length?round(sum(gpu)/gpu.length):null};
}
export async function measure(id,mem,{minute=false}={}){
 const {req,run,frames}=location(id);
 const proof=await replay(id);
 assert.deepEqual(proof.proof.map(r=>r.op),['player','wake','pan-right','pan-left','tilt-up','tilt-down']);
 const raw=read(join(run,'play.log.err')).subarray(0,proof.logPrefixBytes);
 const r=report(raw),log=raw.toString();
 assert.equal(proof.logPrefixSHA256,r.sha256);
 const w=r.water,flags=w.flags;
 assert(flags.hostRtOn&&!flags.hostRtOff&&!flags.panicMarker&&!flags.samplesWithFg&&!flags.samplesRequestingFg&&flags.presentationSamples>0);
 assert(flags.lastRoute.swap_w===3840&&flags.lastRoute.swap_h===2160);
 const isQ=req.mode==='quality';
 if(!isQ)assert(log.includes('uw: native guard verified pages=32768 references=4 scale=1.0')&&
   log.includes('native guard: capacities verified before title start')&&!log.includes('Jjamppong FSR dispatch'));
 const t=read(join(run,'frametimes.us'));
 const parts=t.subarray(0,t.lastIndexOf(10)).toString().split(/\r?\n/);
 assert(parts.every(x=>/^[1-9]\d*$/.test(x)));
 const values=parts.map(Number);
 const actionFrom=proof.proof[2].frames[0],end=proof.proof.at(-1).frames[2];
 const [first,last]=held(values,end);
 const through=minute?minuteEnd(values,actionFrom):last;
 assert(through>=last,'60 seconds do not cover the entire prescribed sequence');
 const grants=[...log.matchAll(/Jjamppong isolated camera v1 frame=(\d+) can_pan=(true|false) why="([^"]+)"/g)].map(m=>({n:+m[1],ok:m[2]==='true'&&m[3]==='ok'}));
 const starts=grants.findLastIndex(g=>g.n<=actionFrom),stops=grants.findIndex(g=>g.n>=through);
 assert(starts>=0&&stops>starts&&grants.slice(starts,stops+1).every(g=>g.ok),'camera lock in trial');
 const stop=/^stopped frame=([1-9]\d*)$/.exec(r.qa.at(-1));
 assert(r.qa.length===13||(r.qa.length===14&&stop&&+stop[1]>through),'additional commands or early stop');
 const active=span(w.intervals,actionFrom,end,values,req.cap);
 const still=span(w.intervals,first,last,values,req.cap);
 const mixed=minute?span(w.intervals,actionFrom,through,values,req.cap):null;
 if(mixed){
   const captures=new Set(readdirSync(frames).flatMap(s=>{
     const match=/^frame-([1-9]\d*)\.png$/.exec(s);
     return match?[+match[1]]:[];
   }));
   assert(proof.proof.every(s=>s.frames.every(f=>captures.has(f))));
   for(const range of [active,still,mixed])range.tail=slowFrames(values,range,captures);
   for(const range of [active,still,mixed]){
     range.savedFrames=[...captures].filter(n=>n>=range.first&&n<=range.last).sort((a,b)=>a-b);
     range.slowSaved=range.tail.filter(s=>s.captureOffset===0).length;
   }
   assert(!flags.deviceFaultMarker&&mixed.totalUs>=60e6);
   assert(grants.slice(starts+1,stops+1).every((g,i)=>g.n>grants[starts+i].n));
   assert(log.split('\n').some(s=>s.includes('Jjamppong presentation route')&&
     Date.parse(s.split(' ')[0])>=Date.parse(still.endUtc)&&Date.parse(s.split(' ')[0])<=Date.parse(mixed.endUtc)&&
     s.includes('swap_w=3840 swap_h=2160 ')));
   if(isQ)assert(qualityProof(log).some(s=>Date.parse(s)>=Date.parse(still.endUtc)&&Date.parse(s)<=Date.parse(mixed.endUtc)));
 }
 const changes=[...log.matchAll(/^(\S+Z)\s+INFO larp_gpu::cardmem: streaming pressure: .*? level=(\d+) .*?card_over_budget=(true|false)/gm)].map(m=>({at:m[1],level:+m[2],over:m[3]==='true'}));
 const atEnd=changes.filter(m=>Date.parse(m.at)<=Date.parse(still.endUtc));
 const mrt=[...log.matchAll(/MRT candidate present_counter=(\d+).*? color_w=(\d+) color_h=(\d+) depth_w=(\d+) depth_h=(\d+)/g)]
   .filter(m=>+m[1]>=actionFrom&&+m[1]<=last&&m[2]===m[4]&&m[3]===m[5]&&m[2]+'x'+m[3]===req.requiredExtent);
 assert(mrt.length,'no matching color/depth dimensions');
 const dispatches=isQ?qualityProof(log).filter(s=>Date.parse(s)>=Date.parse(active.startUtc)&&Date.parse(s)<=Date.parse(still.endUtc)):[];
 if(isQ)assert(dispatches.length>=2);
 const samples=read(mem).toString().trim().split('\n').map(s=>JSON.parse(s));
 assert(samples.every((x,i)=>x.sample===i&&x.package===(isQ?'play-lmb-qs':'play-lmb-idle')&&x.birthUtc===samples[0].birthUtc));
 const routes=log.split('\n').filter(s=>s.includes('Jjamppong presentation route')).map(s=>/frame=(\d+) .*swap_w=3840 swap_h=2160 /.exec(s))
   .filter(m=>m&&+m[1]>=actionFrom&&+m[1]<=last);
 assert(routes.length);
 for(const range of [active,still])range.os=sensors(samples,range);
 const snaps=proof.proof.map(p=>p.frames.map(n=>join(frames,'frame-'+n+'.png')));
 return {req,snaps,results:{id,run,exe:req.sha256,logPrefixBytes:r.bytes,logPrefixHash:r.sha256,
   render:req.requiredExtent,matchedMrt:mrt.length,dispatches,presentationSamples:routes.length,fgSamples:flags.samplesWithFg,
   active,still,...(mixed?{mixed}:{}),textureChangesThroughWindow:atEnd,peakTextureLevelAcrossLog:Math.max(0,...changes.map(m=>m.level)),
   overBudgetTextureEvents:changes.filter(m=>m.over).length,deviceFault:flags.deviceFaultMarker}};
}
export async function paired(nativeId,fsrId,nativeMem,fsrMem){
 const a=await measure(nativeId,nativeMem),b=await measure(fsrId,fsrMem);
 assert(!('tracePreset' in a.req)&&!('tracePreset' in b.req),'separate profiled runs');
 const title=b.req.rtBuildFlags==='title';
 const drawn=Object.hasOwn(b.req,'drawnReceipt');
 assert(!Object.hasOwn(a.req,'drawnReceipt'));
 assert(a.req.mode===(title||drawn?'quality':'off')&&b.req.mode==='quality');
 if(title||drawn){
   const {balance:arm,...baseline}=a.req;
   const {balance:test,rtBuildFlags,drawnReceipt,...treatment}=b.req;
   assert(arm!==test&&!Object.hasOwn(a.req,'rtBuildFlags'));
   assert.deepEqual(baseline,treatment,'unmatched FSR configuration');
 }
 for(const key of ['rt','fg','oneQueue','test','rtShadows','fullDigest','titleConfig','inputSha256','slots','output','heatHaze'])assert.deepEqual(a.req[key],b.req[key],key);
 const alignment={};
 for(const axis of ['x','y']){
   const reg=await compareFrames([a.snaps[5][2],a.snaps[5][2],b.snaps[5][2]],axis);
   const {direction,medianX4kPx,medianY4kPx,agree,matches}=reg.action;
   alignment[axis]={direction,medianX4kPx,medianY4kPx,agree,matches};
 }
 const conditions=drawn?{quality:a.results,priorDraws:b.results,receipt:b.req.drawnReceipt}:
   title?{quality:a.results,titleFlags:b.results}:{native:a.results,quality:b.results};
 return {schema:1,saveDigest:a.req.fullDigest,...conditions,alignment,
   limits:[drawn?'Same settings. Prior draws supplied to the second run only. One run per condition.':
     title?'Same binary and inputs, LARP_RT_FAST_TRACE=0 requested on the second run. Effective individual flags are not logged.':
     'Same save, specified scene and inputs. Two renderer binaries. Similar camera poses, not exact trajectory playback.',
     'Still is 30 seconds from 2 seconds after last capture. Camera state sampled, not a guarantee of zero motion. Automatic PNGs included.',
     'Present CPU wait and VRAM snapshots cover whole overlapping 10-second intervals. Not GPU pass durations.',
     'Missing OS readings are null. Pressure-level events indicate streaming decisions, not observed mip counts or proven image defects.']};
}
if(import.meta.main){
 const args=process.argv.slice(2);assert.equal(args.length,4);
 console.log(JSON.stringify(await paired(...args),null,2));
}
