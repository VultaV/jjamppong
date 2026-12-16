// Audit existing closed native 4K runs. No launch, network access or cache access.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {budget} from './native-budget66.mjs';
import {parseLmb} from './lmb-log-evidence.mjs';
import {parseWater} from './water-log.mjs';
import {tlasGpu} from './lmb-tlas67-gpu.mjs';
import {placement,poolBound} from './lmb-placement100.mjs';
import {parseCycles} from './vram-trend.mjs';

const gpuKeys=['graphics','rtBuild','shadowPair','compute39f0','copyWait','betweenLists'];
const hostKeys=['presentMs','fenceMs','psoMs'];

const hash=b=>createHash('sha256').update(b).digest('hex');
const sum=a=>a.reduce((x,y)=>x+y,0);
const round=x=>Number(x.toFixed(6));
const mean=a=>round(sum(a)/a.length);
const time=s=>{const t=Date.parse(s);assert(Number.isFinite(t));return t};
export function sliceWindow(deltas,row){
  const {frames,through,elapsed_us,max_us,over100}=row;
  const start=through-frames-1,end=through-1;
  assert(Number.isSafeInteger(elapsed_us)&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<end&&end<=deltas.length);
  const d=deltas.slice(start,end);
  assert(d.every(x=>Number.isSafeInteger(x)&&x>0));
  const total=sum(d),drift=elapsed_us-total;
  assert(Number.isSafeInteger(total));
  assert(drift>=0&&drift<frames&&Math.max(...d)===max_us&&d.filter(x=>x>100000).length===over100,'interval mismatch');
  const sorted=d.toSorted((a,b)=>b-a),n=Math.ceil(frames/100);
  return {meanMs:round(total/frames/1000),over50:d.filter(x=>x>50000).length,
    p99Ms:sorted[Math.floor(frames/100)]/1000,low1Fps:round(n*1e6/sum(sorted.slice(0,n)))};
}
export function pairedMemory(row,samples){
  const m=row.cachedMemory;
  const hits=samples.filter(s=>s.through===row.through);
  assert.equal(hits.length,1,'missing/duplicate budget checkpoint');
  const [b]=hits;
  assert(m&&m.budget>0&&m.budget_frame===row.through&&b.system===m.budget&&b.used===m.used,
    'memory snapshot counters or amounts disagree');
  assert(b.invalid===0&&Math.abs(time(b.utc)-time(row.utc))<=10,'unreliable checkpoint');
  return {used:m.used,budget:m.budget,usagePct:round(100*m.used/m.budget),
    ...placement({used:m.used,budget:m.budget}),looks:b.looks,over:b.over,wouldTrim:b.would_trim};
}
export function inside(gpu,row){
  if(!gpu)return null;
  const end=time(row.utc),start=end-row.elapsed_us/1000;
  const list=gpu.rows.filter(g=>time(g.start)>=start&&time(g.end)<=end);
  if(!list.length)return null;
  const frames=sum(list.map(g=>g.frames));
  let cursor=start,ms=0;
  for(const g of list){
    assert(Number.isSafeInteger(g.frames)&&g.frames>0&&time(g.start)>=cursor&&time(g.end)>time(g.start));
    cursor=time(g.end);
    ms+=cursor-time(g.start);
  }
  const out={frames,reports:list.length,ranges:list.map(g=>[g.start,g.end]),
    coveragePct:round(ms*100000/row.elapsed_us)};
  for(const name of gpuKeys){
    const ok=list.every(g=>Number.isFinite(g.msPerFrame[name]));
    out[name]=ok?round(sum(list.map(g=>g.frames*g.msPerFrame[name]))/frames):null;
  }
  return out;
}
export function cameraEvents(text,w,events){
  const recorded=[...text.matchAll(/^(\S+Z)\s+INFO\s+larp_hle::modules::gameinput::bench: Jjamppong camera minute v1 event="([a-z_]+)" frame=(\d+) elapsed_ms=(\d+)\r?$/gm)]
    .map(([,stamp,name,frame,ms])=>({name,frame:+frame,ms:+ms,utc:time(stamp)}));
  assert.deepEqual(recorded,events,'camera events disagree with review');
  assert.deepEqual(events.map(x=>x.name),['armed','begin','right','right_end','left','left_end','done']);
  assert(events.every((e,i)=>!i||e.frame>events[i-1].frame&&e.utc>events[i-1].utc));
  assert(events[1].frame+1===w.first&&Math.abs(events[1].utc-time(w.startUtc))<180&&
    events.at(-1).frame>w.last&&events.at(-1).utc>=time(w.endUtc),'camera window mismatch');
  assert(Math.abs(time(w.endUtc)-time(w.startUtc)-w.totalUs/1000)<1);
}
function audit(assets){
  const {log,frames,metrics}=assets;
  const r=JSON.parse(assets.review),w=r.window;
  assert(hash(assets.review)===metrics.reviewSHA256&&hash(log)===r.logHash,'input digest mismatch');
  assert.equal(r.native.route,'mode_6_layer_not_requested');
  assert(/^[a-f0-9]{64}$/.test(r.save));
  const minute=budget(metrics,r,frames);
  const text=log.toString(),dt=frames.toString().trimEnd().split(/\r?\n/).map(Number);
  const {budgets,missed}=parseLmb(text);
  assert.equal(missed,0);
  const gpu=text.includes('larp_gpu::jjam_sums:')?tlasGpu(log,r):null;
  cameraEvents(text,w,r.events);
  // Only snapshot values are joined. A cumulative 900-sample cycle can
  // extend outside the minute, so don't count it as 900 matching frames.
  const pool=parseCycles(text).filter(c=>time(c.utc)>=time(w.startUtc)&&time(c.utc)<time(w.endUtc))
    .map(c=>({utc:c.utc,cardMiB:c.cardMiB,budgetMiB:c.budgetMiB,copiesMiB:c.copiesMiB,
      copyBufferMiB:c.copyBufferMiB,copyHeapMiB:c.copyHeapMiB,copyPieceMiB:c.copyPieceMiB,
      ...poolBound(c)}));
  assert(pool.length,'no copy pool snapshots');
  const ranges=[[r.events[2].frame,r.events[3].frame],[r.events[4].frame,r.events[5].frame]];
  const rows=parseWater(text).intervals.filter(x=>x.through-x.frames+1>=w.first&&x.through<=w.last);
  assert(rows.length>=3,'short coverage');
  const intervals=rows.map((row,i)=>{
    const first=row.through-row.frames+1;
    assert(row.counterGap===0&&row.timed&&row.rt&&row.rt.refused===0&&row.rt.site_drops===0);
    assert(!i||rows[i-1].through===first-1,'interval gap');
    const pose=ranges.some(([a,b])=>row.through>=a&&first<=b)?'moving':
      row.through<ranges[0][0]?'start':row.through<ranges[1][0]?'turned':'end';
    const {present_us,gpu_wait_us,pso_wait_us}=row.waitsUs;
    const host=Object.fromEntries([present_us,gpu_wait_us,pso_wait_us].map((us,k)=>
      [hostKeys[k],round(us/1000/row.frames)]));
    return {first,last:row.through,frames:row.frames,pose,endUtc:row.utc,elapsedUs:row.elapsed_us,
      host,...sliceWindow(dt,row),
      memory:pairedMemory(row,budgets),gpu:inside(gpu,row)};
  });
  return {id:r.id,save:r.save,pool,reviewSHA256:metrics.reviewSHA256,frames:minute.frames,fps:minute.fps,
    low1Fps:minute.low1Fps,p99Ms:minute.p99Ms,meanMs:minute.meanMs,over50:minute.over50ms,
    gpu:gpu?{frames:gpu.frames,reports:gpu.reports,...gpu.msPerFrame}:null,intervals};
}

// Per-run contrasts avoid treating different builds' absolute speeds as matched.
// GPU observations cover only complete nested reports. No boundary interpolation.
export function contrast(runs,quiet=false){
  const rows=runs.map(r=>{
    const windows=r.intervals.filter(x=>!quiet||x.pose!=='moving').toSorted((a,b)=>a.p99Ms-b.p99Ms);
    if(windows.length<2||windows[0].p99Ms===windows.at(-1).p99Ms)return null;
    const a=windows[0],b=windows.at(-1);
    const pair={id:r.id,p99Ms:round(b.p99Ms-a.p99Ms),usagePoints:round(b.memory.usagePct-a.memory.usagePct)};
    for(const k of hostKeys)pair[k]=round(b.host[k]-a.host[k]);
    for(const k of gpuKeys){
      pair[k]=Number.isFinite(a.gpu?.[k])&&Number.isFinite(b.gpu?.[k])?round(b.gpu[k]-a.gpu[k]):null;
    }
    return pair;
  }).filter(Boolean);
  const out={};
  for(const k of ['p99Ms','usagePoints',...hostKeys,...gpuKeys]){
    const xs=rows.map(x=>x[k]).filter(Number.isFinite);
    out[k]={n:xs.length,positive:xs.filter(x=>x>0).length,meanDelta:xs.length?mean(xs):null};
  }
  return {rows,out};
}
export function replay(assets){
  assert(assets.length>=2);
  const runs=assets.map(audit);
  for(const k of ['id','reviewSHA256'])assert.equal(new Set(runs.map(r=>r[k])).size,runs.length);
  assert.equal(new Set(runs.map(r=>r.save)).size,1,'different save');
  for(const k of ['logHash','window']) {
    const identities=assets.map(a=>JSON.parse(a.review)[k]);
    assert.equal(new Set(identities.map(x=>k==='window'?x.traceHash:x)).size,runs.length,'duplicate recording');
  }
  const intervals=runs.flatMap(r=>r.intervals),m=intervals.map(i=>i.memory);
  const pool=runs.flatMap(r=>r.pool),coverage=intervals.filter(i=>i.gpu).map(i=>i.gpu.coveragePct);
  const summary={runs:runs.length,minuteFrames:sum(runs.map(r=>r.frames)),over50:sum(runs.map(r=>r.over50)),
    intervals:m.length,intervalFrames:sum(intervals.map(i=>i.frames)),pairedGpuIntervals:intervals.filter(i=>i.gpu).length,
    gpuFrames:sum(runs.map(r=>r.gpu?.frames??0)),nestedGpuFrames:sum(intervals.map(i=>i.gpu?.frames??0)),
    minUsagePct:Math.min(...m.map(x=>x.usagePct)),maxUsagePct:Math.max(...m.map(x=>x.usagePct)),
    minHeadroom:Math.min(...m.map(x=>x.headroom)),maxHeadroom:Math.max(...m.map(x=>x.headroom)),
    minCoveragePct:coverage.length?Math.min(...coverage):null,maxCoveragePct:coverage.length?Math.max(...coverage):null,
    poolSnapshots:pool.length,minCopiesMiB:Math.min(...pool.map(c=>c.copiesMiB)),maxCopiesMiB:Math.max(...pool.map(c=>c.copiesMiB)),
    shortEvenWithoutCopies:pool.filter(c=>c.stillShort===true).length,ambiguousBound:pool.filter(c=>c.stillShort===null).length,
    fixedBudgetShort:m.filter(x=>x.short===true).length,unknownRoom:m.filter(x=>x.short===null).length,
    overBudget:m.filter(x=>x.overBudget===true).length,
    maxCumulativeOver:Math.max(...m.map(x=>x.over)),maxCumulativeTrim:Math.max(...m.map(x=>x.wouldTrim))};
  // Secondary sensitivity check: only full intervals after the last input.
  // This keeps the same route phase, not necessarily the same pixels.
  const afterTurn=contrast(runs.map(r=>({...r,intervals:r.intervals.filter(i=>i.pose==='end')})));
  return {summary,runs,all:contrast(runs),stationary:contrast(runs,true),afterTurn,
    matchingCameraProven:false,actualMoves:null,performanceVerdict:null,autoAdopt:false};
}
if(import.meta.main){
  const files=process.argv.slice(2);
  assert(files.length>=8&&files.length%4===0,'review.json metrics.json play.log.err frametimes.us per run');
  const inputs=[];
  for(let i=0;i<files.length;i+=4){
    const [review,metadata,log,frames]=files.slice(i,i+4).map(p=>readFileSync(p));
    inputs.push({review,metrics:JSON.parse(metadata),log,frames});
  }
  console.log(JSON.stringify(replay(inputs),null,2));
}
