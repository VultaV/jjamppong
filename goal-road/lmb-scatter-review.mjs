// Read-only comparison of 21/28 and of the same-drive 29/28 pair.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {metrics} from './lmb-anchor-metrics.mjs';
import {blocks,groups} from './lmb-gpu-review.mjs';
import {validate28,arm28} from './lmb-28-arm.mjs';
import {profileEngine} from './pilot-quality.mjs';
import {offloadRoot,priorAudit} from './warm.mjs';

const dir=join(base,'reports/vram/lmb-profile');
const tag='layer: heap scatter upload';
const after='between lists: a list the queue had and not begun, after '+tag;
const primary="larp_gpu::cardzones: the card's time by what ran (LARP_CARD_TIMES)";
const round=x=>+x.toFixed(6);
const sum=xs=>xs.reduce((t,x)=>t+x,0);
const stamp=line=>line.split(' ',1)[0];

export function matchScatterRequests(control,trial,reference=21){
  assert(reference===21||reference===29);
  assert.equal(control.balance,'lmb-pad-'+reference);
  assert.equal(trial.balance,arm28);
  assert(!validate28(control)&&validate28(trial));
  assert.deepEqual(trial,{...control,balance:arm28,heapScatter:true},'unmatched controls');
}

// The start of the actual DirectStorage store is the runtime path witness.
// The arm's warm and seed receipts describe the initial inputs only.
export function driveWitness(log,id,startUtc){
  const path=join(offloadRoot(id),'cache');
  const rows=log.split(/\r?\n/).filter(s=>s.includes('larp_hle::modules::dstorage::store: dstorage store:')&&s.includes(' dir='));
  assert.equal(rows.length,1,'expected one DirectStorage directory record');
  const m=/^(\S+Z)\s+INFO larp_hle::modules::dstorage::store: dstorage store: new \(another decoder, format or none before\) dir=(\S+) emptied_mb=0$/.exec(rows[0]);
  assert(m&&Date.parse(m[1])<Date.parse(startUtc),'missing fresh store initialization before the minute');
  assert.equal(m[2],join(path,'dstorage'),'wrong DirectStorage directory');
  return {path,store:m[2],initializedUtc:m[1]};
}
export function checkedReceipts(req,seedBytes,warmBytes,prior){
  assert([arm28,'lmb-pad-29'].includes(req.balance));
  const seed=JSON.parse(seedBytes),{mode,...warm}=JSON.parse(warmBytes);
  assert.equal(mode,req.balance);
  assert.deepEqual(seed,{slots:req.slots,digest:req.inputSha256,fullDigest:req.fullDigest});
  const {blake3Checked,blake3Proof,...inventory}=warm;
  assert.equal(blake3Checked,false);
  assert.equal(inventory.snapshotSha256,req.snapshotSha256);
  assert.deepEqual(blake3Proof,priorAudit(prior,inventory));
  return {seed,warm};
}
function driveTrial(n,req,log,m){
  const folder=join(base,'reports/vram/lmb-pilot');
  const bytes=(kind,t)=>read(join(folder,kind+'-pad-'+t+'.json'));
  const seed=bytes('seed',n),warm=bytes('warm',n),prior=bytes('warm',3);
  const seed28=bytes('seed',28),warm28=bytes('warm',28);
  assert.equal(sha(seed28),'1a711089d610d1371ccaadea017485bbe5f1df8e783cbbdff69b41dea4a0d76e');
  assert.equal(sha(warm28),'d5e5bd3e22dedd8bc0010f60e683ed28659a6036594c750816c9fa6ded7a8e6e');
  const input=checkedReceipts(req,seed,warm,prior);
  assert.deepEqual(input,checkedReceipts(location(arm28).req,seed28,warm28,prior),'different initial cache or seed');
  assert.equal(sha(read(join(dir,'memory-'+n+'.ndjson'))),m.memorySHA256);
  assert(m.gpu.continuous&&m.gpu.coverageMs===Date.parse(m.window.endUtc)-Date.parse(m.window.startUtc));
  return {...driveWitness(log,req.balance,m.window.startUtc),memorySHA256:m.memorySHA256,
    framesSHA256:m.framesSHA256,warmSHA256:sha(warm),seedSHA256:sha(seed),inventorySHA256:input.warm.sha256};
}

// The reported list is ordered by the unrounded time of each work or gap
// label and truncated at 40. Each entry is rounded to .001 ms/frame. A label
// missing from a full list may cost up to rank 40 plus half a print unit.
// This bounds the attributed, timestamped layer only, not actual GPU work.
export function labelBounds(rows){
  assert(rows.length);
  let listed=0,listedFrames=0,full=0,followingGap=0,frames=0,lower=0,upper=0,printed=0;
  for(const {frames:n,ranked} of rows){
    assert(Number.isSafeInteger(n)&&n>0&&ranked.length<=40);
    frames+=n;
    let prev=Infinity,hit=null;
    for(const {name,ms} of ranked){
      assert(Number.isSafeInteger(ms)&&ms>=0&&ms<=prev,'invalid rank order');
      prev=ms;
      if(name===after)followingGap++;
      if(name!==tag)continue;
      assert.equal(hit,null,'duplicate heap scatter label');
      hit=ms;
    }
    if(ranked.length===40)full++;
    if(hit!==null){
      listed++;
      listedFrames+=n;
      printed+=n*hit;
      lower+=n*Math.max(0,2*hit-1);
      upper+=n*(2*hit+1);
    }else if(ranked.length===40)upper+=n*(2*prev+1);
  }
  return {reports:rows.length,frames,full,listed,listedFrames,followingGap,
    printedMsPerFrame:listed?round(printed/frames/1000):null,
    lowerMsPerFrame:Math.floor(lower*500/frames)/1e6,upperMsPerFrame:Math.ceil(upper*500/frames)/1e6};
}
function ranking(line){
  // groups() has already checked the entire report grammar, including waits.
  const start='the longest stretch in ms): ',stop='; the draws of all pipelines by their last stage';
  const i=line.indexOf(start),j=line.indexOf(stop);
  assert(i>=0&&j>=i+start.length);
  const text=line.slice(i+start.length,j);
  return text?text.split('; ').map(s=>{
    const m=/^(.+) (\d+\.\d{3}) \(\d+\.\d, \d+\.\d{3}\)$/.exec(s);
    assert(m,'malformed ranked work');
    return {name:m[1],ms:Math.round(+m[2]*1000)};
  }):[];
}
export function scatterState(lines,bounds,requested){
  const state=lines.filter(s=>s.includes('larp_gpu::host:')&&s.includes('heap scatter:'));
  assert(state.length<=1,'multiple heap scatter initialization records');
  const line=state[0];
  const ready=!!line?.includes('heap scatter: compute shader ready (replaces batched CopyBufferRegion for fed heap)');
  const unavailable=!!line?.includes('heap scatter: unavailable, falling back to copy queue');
  if(line)assert(ready!==unavailable&&Number.isFinite(Date.parse(stamp(line))),'unknown initialization');
  const seen=!!(bounds.listed||bounds.followingGap);
  assert(!seen||ready,'layer mark without successful initialization');
  assert(requested||(!line&&!seen),'unexpected heap scatter in control');
  assert(!lines.some(s=>s.includes('heap scatter could not')||s.includes('could not wait for heap scatter')),'scatter send or synchronization failed');
  return {requested,ready,unavailable,initUtc:line?stamp(line):null,
    evidence:bounds.listed?'timed-layer':bounds.followingGap?'after-layer-marker':
      ready?'initialized-only':unavailable?'fallback':requested?'not-observed':'not-requested'};
}

function fedHeap(lines,window){
  const lo=Date.parse(window.startUtc),hi=Date.parse(window.endUtc);
  const rows=[];
  for(const line of lines){
    if(!line.includes("larp_gpu::heapfeed: the fed graphics heap's copies by where they lie"))continue;
    const end=Date.parse(stamp(line));
    assert(Number.isFinite(end));
    if(end<=lo||end>=hi)continue;
    const m=/\(LARP_CARD_TIMES\), per frame: (\d+\.\d) sends of (\d+\.\d) copies; .* (\d+\.\d) blocks$/.exec(line);
    assert(m,'invalid heapfeed sample');
    assert(!rows.length||end>rows.at(-1).end);
    rows.push({end,sends:+m[1],copies:+m[2],blocks:+m[3]});
  }
  rows.shift();
  if(!rows.length)return null;
  const mean=k=>round(sum(rows.map(r=>r[k]))/rows.length);
  return {reports:rows.length,meanSendsPerFrame:mean('sends'),meanCopiesPerFrame:mean('copies'),meanBlocksPerFrame:mean('blocks')};
}
export function scatterEvidence(log,gpu,requested){
  const {card,queues,window}=gpu;
  const lines=log.split(/\r?\n/);
  const byTime=new Map(lines.filter(line=>line.includes(primary)).map(line=>[stamp(line),ranking(line)]));
  assert.equal(byTime.size,card.primaryCount);
  const {rows}=blocks(log,window);
  const b=labelBounds(rows.map(r=>({frames:r.frames,ranked:byTime.get(r.end)})));
  assert.equal(b.frames,card.frames);
  assert.equal(b.reports,card.reports);
  assert.equal(b.full,card.coverage.top40FullReports);
  const lookup=(group,name)=>card[group].find(r=>r.name===name&&r.queue==='graphics')??null;
  const upload=lookup('work',tag);
  assert.equal(upload?.reports??0,b.listed);
  assert.equal(upload?.framesListed??0,b.listedFrames);
  assert.equal(lookup('betweenLists',after)?.reports??0,b.followingGap);
  if(upload)assert(Math.abs(upload.printedContributionMsPerFrame-b.printedMsPerFrame)<=1.001e-6);
  const status=scatterState(lines,b,requested);
  // A label from loading or shutdown is not evidence for the camera minute.
  const participation=[...byTime].filter(([,items])=>items.some(v=>v.name===tag||v.name===after));
  if(participation.length)assert(status.ready&&Date.parse(status.initUtc)<=Date.parse(participation[0][0]));
  const wholeRunMarkers={reports:byTime.size,listed:participation.filter(([,items])=>items.some(v=>v.name===tag)).length,
    either:participation.length,firstEnd:participation.at(0)?.[0]??null,lastEnd:participation.at(-1)?.[0]??null};
  const copy=lookup('submittedWaits','behind a wait for the copy queue');
  const direct=card.submittedWaits.filter(r=>r.queue==='graphics');
  const complete=card.coverage.submissionWaitReports===card.reports;
  const copyMs=complete?copy?.printedContributionMsPerFrame??0:null;
  const lateMs=complete?copy?.listedLateMsPerFrame??0:null;
  return {status,wholeRunMarkers,heapFeed:fedHeap(lines,window),upload,bounds:b,
    timing:{frames:card.frames,reports:card.reports,precedingEnd:card.precedingEnd,through:card.lastReportUtc,
      missingMarks:card.missingMarks,graphics:queues.graphics.perFrame,top40SharePct:queues.graphics.top40SharePct},
    gaps:{betweenLists:lookup('betweenLists','between lists'),submissionWaitReports:card.coverage.submissionWaitReports,
      graphicsWaits:direct,copyMs,lateMs,earlierMs:complete?round(copyMs-lateMs):null,
      allSubmittedMs:complete?round(sum(direct.map(r=>r.printedContributionMsPerFrame))):null}};
}

export async function scatterTrial(n,drive=n===29){
  assert(n===21||n===28||n===29);
  assert(typeof drive==='boolean'&&(n===28||drive===(n===29)));
  const id='lmb-pad-'+n;
  const {req,run}=location(id);
  assert.equal(req.balance,id);
  assert.equal(req.sha256,profileEngine);
  assert.equal(validate28(req),n===28);
  if(n===29)matchScatterRequests(req,location(arm28).req,n);
  assert.equal(JSON.parse(read(join(run,'exit.json'))).code,0);
  const m=await metrics(String(n));
  const metricsBytes=read(join(dir,'metrics-'+n+'.json'));
  assert.deepEqual(JSON.parse(metricsBytes),m);
  const raw=read(join(run,'play.log.err')),log=raw.toString();
  const review=read(join(dir,'review-'+n+'.json')),gpuBytes=read(join(dir,'gpu-'+n+'.json'));
  assert.equal(sha(raw),m.logSHA256);
  assert.equal(sha(review),m.reviewSHA256);
  const {window:w,save}=JSON.parse(review),gpu=JSON.parse(gpuBytes);
  assert.equal(save,req.fullDigest);
  assert(w.targetFps===60&&w.minLow1Fps===50&&w.low1Fps===m.tail.low1Fps);
  assert.deepEqual(gpu,{id,exe:profileEngine,logSHA256:m.logSHA256,reviewSHA256:m.reviewSHA256,
    labelSHA256:sha(read(join(import.meta.dirname,'lmb-pass-labels.json'))),window:m.window,...groups(log,m.window)});
  return {id,logSHA256:m.logSHA256,reviewSHA256:m.reviewSHA256,gpuSHA256:sha(gpuBytes),metricsSHA256:sha(metricsBytes),
    window:m.window,meanMs:w.meanMs,low1Fps:w.low1Fps,p99ms:w.p99ms,bothRatesMet:w.bothRatesMet,
    usagePct:m.gpu.meanPct,rt:m.rt.coveringMinute,headroomGiB:w.coveringIntervals.minHeadroomGiB,
    ...scatterEvidence(log,gpu,n===28),...(drive?{cache:driveTrial(n,req,log,m)}:{})};
}
export async function scatterReport(reference=21){
  assert(reference===21||reference===29);
  const {req:control}=location('lmb-pad-'+reference),{req:trial}=location(arm28);
  matchScatterRequests(control,trial,reference);
  const a=await scatterTrial(reference),b=await scatterTrial(28,reference===29);
  function diff(get){
    const x=get(a),y=get(b);
    return Number.isFinite(x)&&Number.isFinite(y)?round(y-x):null;
  }
  return {schema:1,control:a,trial:b,difference:{
      fps:diff(t=>t.window.fps),low1Fps:diff(t=>t.low1Fps),meanMs:diff(t=>t.meanMs),p99ms:diff(t=>t.p99ms),
      graphicsMs:diff(t=>t.timing.graphics.total),layerMs:diff(t=>t.timing.graphics.layer),
      copyGapMs:diff(t=>t.gaps.copyMs),lateCopyGapMs:diff(t=>t.gaps.lateMs),earlierCopyGapMs:diff(t=>t.gaps.earlierMs),
      submittedMs:diff(t=>t.gaps.allSubmittedMs),headroomGiB:diff(t=>t.headroomGiB)},
    limits:[
      '28 minus '+reference+'. One matched request per arm. Scene motion and timing vary. No causal estimate or image parity.',
      ...(reference===29?['Both fresh DirectStorage paths were observed on D. Matched warm inventories and saves describe launch inputs, not identical system cache or image states.']:[]),
      'FPS and slowest 1% use the camera minute. GPU data uses only complete reports inside it.',
      'Heapfeed averages are unweighted means of printed rates after the first partial row. They cover requests on both paths.',
      'Initialization can precede fallback. A timed layer or following marker supports scatter participation without counting dispatches.',
      'The bounds cover only the measured graphics layer. An unlisted entry may fall below the top 40 cutoff. Missing marks can misattribute work.',
      'Graphics gaps after copy-only waits are outside GPU work totals. They include other delays and are not copy engine timings. Mixed waits are separate.',
      'Late denotes submission less than 1 ms before the preceding list ended or later. It is a subset of the submitted gap.'
    ]};
}
if(import.meta.main){
  const [op,reference='21',...extra]=process.argv.slice(2);
  assert(!extra.length&&['write','verify'].includes(op)&&['21','29'].includes(reference));
  const report=await scatterReport(+reference),path=join(dir,reference==='29'?'scatter-d-28.json':'scatter-28.json');
  if(op==='write')fresh(path,JSON.stringify(report,null,2)+'\n');
  assert.deepEqual(JSON.parse(read(path)),report);
  console.table([report.control,report.trial].map(t=>({id:t.id,activity:t.status.evidence,
    fps:t.window.fps,low1:t.low1Fps,copyGapMs:t.gaps.copyMs,lateMs:t.gaps.lateMs,
    listed:t.bounds.listed,upperMs:t.bounds.upperMsPerFrame})));
  console.log(report.difference);
}
