// Closed native 4K30 runs only. No launches, frame search or scene certification.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const hash=b=>createHash('sha256').update(b).digest('hex');
const fixed=x=>+x.toFixed(6);
const sum=values=>values.reduce((s,x)=>s+x,0);

export function budget(t,review,bytes){
 const {id,engine,logSHA256,framesSHA256}=t;
 assert(typeof id==='string'&&id.length>0);
 assert.equal(id,review.id);
 assert.equal(engine,review.exe);
 assert.equal(logSHA256,review.logHash);
 for(const x of [logSHA256,engine,framesSHA256])assert.match(x,/^[0-9a-f]{64}$/i);
 assert.equal(framesSHA256,hash(bytes),'wrong frame log');
 const n=review.native,w=review.window;
 assert(n.extent==='3840x2160'&&n.requestedCap===30&&n.rtTier==='1.1'&&review.dispatches===0);
 assert.equal(n.fg,'no_request_or_route_in_samples');
 assert(n.samplesByFrameThird.length===3&&n.samplesByFrameThird.every(x=>
   Number.isSafeInteger(x.presentSamples)&&x.presentSamples>0&&Number.isSafeInteger(x.matchedMrt)&&x.matchedMrt>0&&x.clipped===0));
 assert(w.targetFps===30&&w.minLow1Fps===25);
 const all=bytes.toString('utf8').split(/\r?\n/);
 assert.equal(all.pop(),'','truncated log');
 assert(all.every(l=>/^[1-9]\d{0,9}$/.test(l)&&Number(l)<=0xffffffff));
 const {first,last}=w;
 assert(Number.isSafeInteger(first)&&Number.isSafeInteger(last)&&first>=2&&last<=all.length+1&&last>=first);
 const dt=all.slice(first-2,last-1).map(Number);
 assert.equal(hash(dt.join('\n')+'\n'),w.traceHash,'wrong minute');
 const frames=dt.length,totalUs=sum(dt),count=Math.ceil(frames/100);
 assert(Number.isSafeInteger(totalUs)&&totalUs>=60e6&&totalUs-dt.at(-1)<60e6,'first complete minute required');
 const ordered=dt.toSorted((a,b)=>a-b);
 const lowUs=sum(ordered.slice(-count)),fps=frames*1e6/totalUs,low=count*1e6/lowUs;
 assert.equal(frames,w.frames);assert.equal(totalUs,w.totalUs);
 assert.equal(count,w.low1Count);assert.equal(lowUs,w.low1Us);
 assert(Number.isFinite(w.fps)&&Number.isFinite(w.low1Fps));
 assert(Math.abs(w.fps-fps)<=0.000501&&Math.abs(w.low1Fps-low)<=0.000001);
 let worst=0,streak=0,miss=0,firstWorst=null;
 for(let i=0;i<frames;i++){
   if(dt[i]*30>1e6){miss++;streak++}else streak=0;
   if(streak>worst){worst=streak;firstWorst=first+i-streak+1}
 }
 // Every complete one-second span beginning on a Present, including the
 // interval crossing the end. Avoid choosing the fastest segment by hand.
 let best=null,slowest=null,samples=0,time=0,j=0;
 for(let i=0;i<frames;i++){
   while(j<frames&&time<1e6)time+=dt[j++];
   if(time<1e6)break;
   const rate=(j-i)*1e6/time;
   const item={first:first+i,last:first+j-1,us:time,fps:fixed(rate)};
   if(!best||item.fps>best.fps)best=item;
   if(!slowest||item.fps<slowest.fps)slowest=item;
   samples++;time-=dt[i];
 }
 return {id,frames,totalUs,fps:fixed(fps),low1Fps:fixed(low),lowCount:count,lowUs,
   meanMs:fixed(totalUs/frames/1000),p99Ms:ordered[Math.ceil(frames*.99)-1]/1000,
   needMeanCutMs:fixed(Math.max(0,totalUs/frames-1e6/30)/1000),
   low1MarginMs:fixed((40000-lowUs/count)/1000),missed:miss,longestMiss:worst,firstWorst,
   over50ms:dt.filter(x=>x>50000).length,rolling:{samples,slowest,best},
   averageMet:frames*1e6>=30*totalUs,low1Met:count*1e6>=25*lowUs};
}

export function compare(pair,inputs){
 assert(pair.schema===1&&pair.trials.length===2&&inputs.length===2);
 const [a,b]=pair.trials;
 assert(a.id!==b.id&&a.framesSHA256!==b.framesSHA256);
 const runs=pair.trials.map((t,i)=>budget(t,...inputs[i]));
 const exclusions=[];
 const c=pair.comparison,s=pair.still;
 if(c.sameSlotVersions!==true||c.sameInputDigest!==true||c.sameFullDigest!==true)exclusions.push('seed');
 if([a,b].some(t=>!Array.isArray(t.wake?.refused)||t.wake.refused.length))exclusions.push('retry_or_missing');
 const spans=[[23600,23725],[24250,24850]];
 for(const [i,[lo,hi]] of spans.entries()){
   const actual=[a,b].map(t=>t.preWake?.[i]);
   if(!actual.every(x=>x&&Number.isFinite(x.loMs)&&Number.isFinite(x.hiMs)&&
     lo<=x.loMs&&x.loMs<=x.hiMs&&x.hiMs<=hi))exclusions.push('capture_'+(i+1));
   else if(Math.max(...actual.map(x=>x.hiMs))-Math.min(...actual.map(x=>x.loMs))>50)exclusions.push('drift_'+(i+1));
 }
 if(c.preWakeStatus!=='candidate_only')exclusions.push('pre_wake');
 if(s.status!=='candidate_only'||s.geometryCandidate!==true||s.lightCandidate!==true||
   !Array.isArray(s.failures)||s.failures.length)exclusions.push('pre_minute');
 // Stills never prove equivalent camera pose, game time or lighting.
 return {runs,exclusions,matchedScene:false,performanceVerdict:null};
}

if(import.meta.main){
 const [pair,a,x,b,y,...extra]=process.argv.slice(2);
 const json=p=>JSON.parse(readFileSync(p));
 if(pair==='--single'){
   assert(x&&!b&&!y&&!extra.length,'expected --single review.json frames.us');
   const r=json(a),buf=readFileSync(x);
   // The review pins only its timed minute. A pair additionally pins both complete logs.
   const t={id:r.id,engine:r.exe,logSHA256:r.logHash,framesSHA256:hash(buf)};
   console.log(JSON.stringify({...budget(t,r,buf),scope:'single window only'},null,2));
 }else{
   assert(y&&!extra.length,'expected pair.json reviewA.json framesA.us reviewB.json framesB.us');
   console.log(JSON.stringify(compare(json(pair),[[json(a),readFileSync(x)],[json(b),readFileSync(y)]]),null,2));
 }
}
