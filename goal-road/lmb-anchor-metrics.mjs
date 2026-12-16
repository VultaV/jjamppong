// Recompute shader ownership and slow-frame context from an already closed Anchor run.
// This module never starts a game or sends controller commands.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {nativeMinuteProof,reviewMinute} from './pilot-minute-review.mjs';
import {location} from './pilot-review.mjs';
import {report} from './lmb-report.mjs';
import {groups} from './lmb-gpu-review.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {byEngine,nativePackage,nativeProfileEngine,nativeProfilePackage,nativeProfileSource} from './pilot-quality.mjs';
import {sha} from './shadow-local.mjs';

const sum=xs=>xs.reduce((x,y)=>x+y,0);
const round=n=>Number(n.toFixed(4));
const results=mode=>join(base,'reports/vram/lmb-'+mode);

// .NET counter timestamps have 100 ns precision. Keep those digits when
// clipping the two partial samples at the UTC limits of the replay.
function ticks(s){
 const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\.(\d{3,7})Z$/.exec(s);
 assert(m&&Number.isFinite(Date.parse(s)),'invalid UTC evidence');
 return BigInt(Date.parse(m[1]+'Z'))*10000n+BigInt(m[2].padEnd(7,'0'));
}
export function gpuUsage(samples,w,startUtc,exitUtc,mode='anchor'){
 const first=samples[0],lo=ticks(w.startUtc),hi=ticks(w.endUtc);
 assert(first&&lo<hi&&ticks(first.birthUtc)<=ticks(startUtc)&&ticks(startUtc)<lo&&hi<ticks(exitUtc));
 assert(ticks(startUtc)-ticks(first.birthUtc)<10000000n,'process birth mismatch');
 assert(/^pid_\d+_luid_0x[\da-f]+_0x[\da-f]+_phys_\d+$/i.test(first.gpuInstance));
 assert(first.gpu3dInstance.startsWith(first.gpuInstance+'_eng_')&&/_eng_\d+_engtype_3D$/i.test(first.gpu3dInstance));
 const clips=[];
 let last=ticks(first.birthUtc);
 for(const [i,s] of samples.entries()){
   assert.equal(s.sample,i,'missing, duplicate or reordered OS sample');
   assert(s.schema===2&&s.package==='play-lmb-'+mode&&s.birthUtc===first.birthUtc
      &&s.gpuInstance===first.gpuInstance&&s.gpu3dInstance===first.gpu3dInstance,'mixed processes or engines');
   const a=ticks(s.gpu3dBeginUtc),b=ticks(s.gpu3dEndUtc),p=s.gpu3dPercent;
   assert(i===0?a>=last:a===last,'gap or overlap in GPU time coverage');
   assert(a<b&&ticks(s.beginUtc)<=b&&b<=ticks(s.endUtc)&&ticks(s.endUtc)<=ticks(exitUtc));
   assert(Number.isFinite(p)&&p>=0,'missing 3D utilization');
   last=b;
   if(a<hi&&b>lo)clips.push({sample:i,p,whole:a>=lo&&b<=hi,weight:Number((b<hi?b:hi)-(a>lo?a:lo))});
 }
 const total=sum(clips.map(s=>s.weight));
 assert.equal(total,Number(hi-lo),'uncovered time in the camera window');
 const full=clips.filter(s=>s.whole);
 assert(full.length);
 const weighted=rows=>round(sum(rows.map(s=>s.weight*s.p))/sum(rows.map(s=>s.weight)));
 return {
   scope:'Windows process 3D engine. Each interval mean is constant for overlap weighting. High use is a descriptive threshold, not a GPU pass duration.',
   processBirthUtc:first.birthUtc,observedRows:samples.length,continuous:true,overlapRows:clips.length,
   firstSample:clips[0].sample,lastSample:clips.at(-1).sample,coverageMs:total/10000,completeRows:full.length,
   meanPct:weighted(clips),completeOnlyMeanPct:weighted(full),
   minPct:round(Math.min(...clips.map(x=>x.p))),maxPct:round(Math.max(...clips.map(x=>x.p))),
   utilizationBands:[90,95,98].map(p=>{
     const hot=clips.filter(x=>x.p>=p);
     return {atLeastPct:p,rows:hot.length,timePct:round(100*sum(hot.map(x=>x.weight))/total)};
   })
 };
}

// checkAnchors in reviewMinute validates cumulative monotonicity and rejects
// missing or skipped work in *any* 10 s interval covering the camera minute.
function ownership(raw,review){
 const rows=report(raw).water.intervals;
 const keys=['reads','changed','foreign','conflict','wrong','rejected'];
 const snapshots=[...raw.toString().matchAll(/Jjamppong RT owner v1 mode=Guard reads=(\d+) changed=(\d+) foreign=(\d+) conflict=(\d+) wrong=(\d+) rejected=(\d+)/g)]
   .map(m=>m.slice(1).map(Number));
 assert.equal(snapshots.length,rows.length+1);
 assert(snapshots[0].every(n=>n===0));
 const intervals=rows.map((r,i)=>{
   assert(r.rt&&(!i||rows[i-1].through+r.frames===r.through),'RT interval gap');
   const counters=Object.fromEntries(keys.map((k,j)=>[k,snapshots[i+1][j]-snapshots[i][j]]));
   return {first:r.through-r.frames+1,through:r.through,...counters,siteDrops:r.rt.site_drops};
 });
 const {first,last}=review.window;
 const before=intervals.filter(x=>x.through<first),cover=intervals.filter(x=>x.first<=last&&x.through>=first);
 assert(before.length&&cover.length);
 assert.deepEqual(cover.map(({first,siteDrops,...fields})=>fields),review.anchors.samples);
 function totals(xs){
   return {first:xs[0].first,through:xs.at(-1).through,intervals:xs.length,
    ...Object.fromEntries([...keys,'siteDrops'].map(k=>[k,sum(xs.map(x=>x[k]))]))};
 }
 return {scope:'Whole reporting intervals. Rejected references and site drops count different events and must not be added.',
   beforeCoverage:totals(before),coveringMinute:totals(cover),
   beforeWithDrops:before.filter(x=>x.rejected||x.siteDrops)};
}

function tail(raw,{window:w,slowest}){
 const dt=raw.toString().trimEnd().split(/\r?\n/).slice(w.first-2,w.last-1).map(Number);
 assert.equal(dt.length,w.frames);
 assert.equal(sum(dt),w.totalUs);
 const ranked=dt.map((us,i)=>({frame:i+w.first,us})).sort((a,b)=>b.us-a.us).slice(0,Math.ceil(dt.length/100));
 assert.deepEqual(ranked,slowest.map(({frame,us})=>({frame,us})));
 assert.equal(sum(ranked.map(x=>x.us)),w.low1Us);
 assert.equal(ranked.length,w.low1Count);
 const bins=Array.from({length:6},(_,i)=>({fromSecond:i*10,count:0,totalUs:0}));
 const selected=new Set(ranked.map(x=>x.frame));
 let offsetUs=0,streak=0,longestStreak=0;
 for(const [i,us] of dt.entries()){
   if(selected.has(w.first+i)){
     const b=bins[Math.floor(offsetUs/10000000)];
     b.count++;
     b.totalUs+=us;
     longestStreak=Math.max(longestStreak,++streak);
   }else streak=0;
   offsetUs+=us;
 }
 return {
   scope:'Slowest ceil(1% of intervals), assigned by interval start. Time share uses all frame intervals as denominator.',
   count:w.low1Count,totalUs:w.low1Us,meanMs:round(w.low1Us/w.low1Count/1e3),low1Fps:w.low1Fps,
   shareOfTotalTimePct:round(100*w.low1Us/w.totalUs),bestMs:ranked.at(-1).us/1000,worstMs:ranked[0].us/1000,
   longestConsecutiveFrames:longestStreak,bins,
   allFramesOverMs:[20,25,27,28,29,30,33.333,50].map(ms=>({ms,count:dt.filter(x=>x>ms*1000).length})),
   outsideTailFps:round((dt.length-w.low1Count)*1e6/(w.totalUs-w.low1Us))
 };
}

// Keep #19's save, title, content, render settings and control path fixed.
// Only the run name, instrumented build and GPU timers can differ.
export function nativeProfileProof(req,review,raw){
 const input=read(join(results('pilot'),'input-pad-19.json'));
 const baselineSHA256=sha(input);
 assert.equal(baselineSHA256,'ba969e619adade08e5d63104db3d4558ad019acb089e30731660307631b48006');
 const baseline=JSON.parse(input);
 const files=read(join(nativePackage,'files.json'));
 assert.equal(sha(files),baseline.verified.manifest,'native baseline manifest changed');
 const manifest=sha(JSON.stringify({...JSON.parse(files),'Jjamppong.exe':nativeProfileEngine},null,2)+'\n');
 assert.equal(nativeProfileSource,'cba83cdf48d7f4851d0041f07ac06543a36265e6d6afd0d73232acfe2d90a28b');
 assert.equal(review.exe,nativeProfileEngine);
 assert.equal(review.source,nativeProfileSource);
 assert.deepEqual(req,{...baseline,balance:review.id,sha256:nativeProfileEngine,
   verified:{...baseline.verified,engine:nativeProfileEngine,source:nativeProfileSource,manifest},
   cardTimes:true,tracePreset:'gpu-groups',memory:{...baseline.memory,LARP_CARD_TIMES:'1',JJAM_GPU_SUMS:'1'}},
   'native profile drift from #19');
 assert.equal(review.logHash,sha(raw),'native log changed');
 const native=nativeMinuteProof(req,raw.toString(),review.window);
 assert.deepEqual(review.native,native,'native review differs from raw log');
 assert.equal(review.dispatches,0);
 assert.equal(review.matchedMrt,sum(native.samplesByFrameThird.map(s=>s.matchedMrt)));
 assert.equal(review.presentSamples,sum(native.samplesByFrameThird.map(s=>s.presentSamples)));
 const {card}=groups(raw.toString(),review.window,{native:true});
 return {baselineSHA256,manifest,source:review.source,engine:review.exe,native,
   gpuTimers:{reports:card.reports,frames:card.frames,firstReportUtc:card.firstReportUtc,lastReportUtc:card.lastReportUtc}};
}

export async function metrics(n){
 assert(/^[1-9]\d?$/.test(n));
 const id='lmb-pad-'+n,review=await reviewMinute(id);
 const profile=byEngine(review.exe);
 assert(profile&&review.source===profile.source&&review.anchors.mode==='Guard');
 const folder=results(profile.mode);
 const {run,req}=location(id);
 const receipt=read(join(folder,'review-'+n+'.json')),memory=read(join(folder,'memory-'+n+'.ndjson'));
 assert.deepEqual(review,JSON.parse(receipt),'existing review differs from replay');
 const raw=read(join(run,'play.log.err')),times=read(join(run,'frametimes.us'));
 const timedNative=profile.mode==='native-profile';
 if(id==='lmb-pad-30')assert(timedNative,'#30 requires native profile');
 const nativeProfile=timedNative?nativeProfileProof(req,review,raw):null;
 if(nativeProfile){
   assert.equal(sha(read(join(nativeProfilePackage,'files.json'))),nativeProfile.manifest,'native profile package changed');
   nativeProfile.requestSHA256=sha(read(join(run,'request.json')));
 }
 const exit=JSON.parse(read(join(run,'exit.json')));
 const samples=memory.toString().trimEnd().split(/\r?\n/).map(s=>JSON.parse(s));
 const w=review.window;
 return {id,reviewSHA256:sha(receipt),memorySHA256:sha(memory),logSHA256:sha(raw),framesSHA256:sha(times),
   ...(nativeProfile?{nativeProfile}:{}),
   window:{first:w.first,last:w.last,startUtc:w.startUtc,endUtc:w.endUtc,frames:w.frames,fps:w.fps},
   gpu:gpuUsage(samples,w,raw.toString().split(' ',1)[0],exit.at,profile.mode),rt:ownership(raw,review),tail:tail(times,review)};
}
if(import.meta.main){
 const [op,n,...other]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!other.length&&typeof n==='string');
 const data=await metrics(n),folder=results(byEngine(location(data.id).req.sha256).mode),file=join(folder,'metrics-'+n+'.json');
 if(op==='write')fresh(file,JSON.stringify(data,null,2)+'\n');
 assert.deepEqual(data,JSON.parse(read(file)));
 console.log(JSON.stringify(data,null,2));
}
