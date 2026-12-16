// Paired workload report. Raw UTC report boundaries give coarse windows,
// never a claim of matching GPU frames, pixels or an isolated resolution effect.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {evidence,blocks} from './lmb-gpu-review.mjs';
import {location} from './pilot-review.mjs';
import {stage} from './water-stage.mjs';
import {sha} from './shadow-local.mjs';
const out=join(base,'reports/vram/lmb-native-profile');
const sum=x=>x.reduce((a,b)=>a+b,0);
const round=n=>+n.toFixed(6);
const fields=['compute','draw','fsr','layer','other','total'];
const range=a=>({min:round(Math.min(...a)),max:round(Math.max(...a))});
export function rowsFor(data,events){
 const time=k=>events.find(e=>e.name===k).utc;
 const phases=[['start',time('begin'),time('right')],['turn',time('right_end'),time('left')],['end',time('left_end'),time('done')]];
 let prior=Date.parse(data.precedingEnd);
 return data.rows.map(({graphics:g,frames,end})=>{
   const until=Date.parse(end);
   assert(g.kinds>0&&g.hz>0&&frames>0&&frames===g.frames&&prior<until);
   const ms=n=>n*1000/g.hz/frames;
   const phase=phases.find(([,lo,hi])=>prior>=lo&&until<=hi)?.[0]??'mixed';
   prior=until;
   return {phase,frames,end,ms:Object.fromEntries(fields.map(k=>[k,ms(g[k])])),
     passes:Object.fromEntries(g.entries.map(e=>[e.key,ms(e.ticks)]))};
 });
}
function mean(rows,f){return sum(rows.map(r=>r.frames*f(r)))/sum(rows.map(r=>r.frames))}
function pair(a,b,f){
 const q=mean(a,f),n=mean(b,f);
 return {quality:round(q),native:round(n),delta:round(n-q),ratio:q>0?round(n/q):null,
   rangeQ:range(a.map(f)),rangeN:range(b.map(f))};
}
export function compare(q,n){
 assert(q.length>1&&n.length>1);
 const categories=Object.fromEntries(fields.map(k=>[k,pair(q,n,r=>r.ms[k])]));
 for(const side of ['quality','native','delta']){
   const check=sum(fields.slice(0,5).map(k=>categories[k][side]));
   assert(Math.abs(check-categories.total[side])<0.00001,'GPU partition');
 }
 const rows=q.concat(n);
 const all=[...new Set(rows.flatMap(r=>Object.keys(r.passes)))];
 // A missing entry is censored by the 25us threshold, not a free pass.
 const common=all.filter(k=>rows.every(r=>Object.hasOwn(r.passes,k)));
 const passes=common.map(key=>({key,...pair(q,n,r=>r.passes[key])}))
   .sort((a,b)=>b.delta-a.delta||a.key.localeCompare(b.key));
 const phases=[];
 for(const phase of ['start','turn','end']){
   const a=q.filter(r=>r.phase===phase),b=n.filter(r=>r.phase===phase);
   if(!a.length||!b.length)continue;
   phases.push({phase,reports:[a.length,b.length],categories:Object.fromEntries(fields.map(k=>[k,pair(a,b,r=>r.ms[k])]))});
 }
 return {categories,phases,passes,seen:all.length,unmatched:all.length-common.length,
   measuredDeltaMs:round(sum(passes.map(p=>p.delta))),
   outsideMatchedMs:round(categories.compute.delta+categories.draw.delta-sum(passes.map(p=>p.delta)))};
}

async function trial(num,mode,build){
 const id='lmb-pad-'+num, {req,run,folder,arm}=location(id);
 const dir=join(base,'reports/vram/lmb-'+mode);
 const report=prefix=>read(join(dir,prefix+'-'+num+'.json'));
 const review=JSON.parse(report('review')),gpu=JSON.parse(report('gpu')),m=JSON.parse(report('metrics'));
 assert.deepEqual(await evidence(String(num)),gpu);
 assert.equal(sha(report('review')),gpu.reviewSHA256);
 assert.equal(sha(read(join(run,'play.log.err'))),gpu.logSHA256);
 assert.equal(review.source,stage(false,build).output);
 assert.equal(gpu.id,id);
 assert.equal(req.parkedFixture,'v457');
 assert.equal(req.fg,false);
 assert.equal(req.rt,'hardware');
 assert(req.cardTimes&&req.oneQueue);
 assert.equal(req.memory.LARP_CARD_TIMES,'1');
 assert.equal(req.memory.JJAM_GPU_SUMS,'1');
 assert.equal(req.tracePreset,'gpu-groups');
 assert.equal(req.cap,num===29?60:30);
 assert.equal(req.mode,num===29?'quality':'off');
 assert.equal(req.requiredExtent,num===29?'2560x1440':'3840x2160');
 assert.deepEqual(req.output,[3840,2160]);
 const w=review.window;
 const rows=rowsFor(blocks(read(join(run,'play.log.err')).toString(),gpu.window),review.events);
 assert(rows.every(r=>num===29?r.ms.fsr>0:r.ms.fsr===0),'upscaler timing inconsistent');
 assert.equal(gpu.queues.compute.framesWithKinds,0,'unexpected second queue');
 const warm=JSON.parse(read(join(folder,'warm-'+arm+'.json')));
 const info={id,source:review.source,logHash:gpu.logSHA256,exe:gpu.exe,
    run,cap:req.cap,extent:req.requiredExtent,events:review.events.map(e=>e.name),
    frames:w.frames,seconds:w.seconds,fps:w.fps,low:w.low1Fps,lowN:w.low1Count,
    mean:w.meanMs,p99:w.p99ms,max:w.maxMs,activePct:m.gpu.meanPct,fit:w.shareInBudget,
    targetMs:round(1000/req.cap),meanGap:round(w.totalUs/w.frames/1000-1000/req.cap),
    reports:rows.length,profiledFrames:sum(rows.map(r=>r.frames)),labels:gpu.labelSHA256};
 return {req,info,rows,warm,graphics:gpu.queues.graphics};
}
export async function study(){
 const a=await trial(29,'profile','timed-graphics'),b=await trial(32,'native-profile','native-profile');
 for(const k of ['inputSha256','snapshotSha256','slots','fullDigest','titleConfig','playerHash','test','rtShadows','heatHaze','anchorMode','rtPace'])assert.deepEqual(a.req[k],b.req[k],k);
 for(const k of ['sha256','snapshotSha256','stats','prior'])assert.deepEqual(a.warm[k],b.warm[k],k);
 assert.equal(a.info.labels,b.info.labels);
 assert.deepEqual(a.info.events,b.info.events);
 const data=compare(a.rows,b.rows);
 for(const [side,g] of [['quality',a.graphics],['native',b.graphics]]){
   for(const k of fields)assert.equal(data.categories[k][side],g.perFrame[k]);
 }
 for(const p of data.passes){
   const entry=a.graphics.entries.find(e=>e.stage+'.'+e.hash===p.key);
   assert.equal(entry.listedMsPerFrame,p.quality);
   p.role=entry.role;
 }
 return {quality:a.info,native:b.info,save:a.req.fullDigest,warm:a.warm.sha256,
    scope:'Different caps and executables. Complete GPU reports by UTC, weighted by frame count. Passes must be listed in every report of both captures. Labels are associations, not attributions. Unpaired views, not an isolated effect of changing pixel count.',
    ...data};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length);
 const data=await study(),f=join(out,'cost-29-32.json');
 if(op==='write')fresh(f,JSON.stringify(data,null,2)+'\n');
 assert.deepEqual(data,JSON.parse(read(f)));
 console.log(JSON.stringify({quality:data.quality,native:data.native,categories:data.categories,common:data.passes.length}));
}

