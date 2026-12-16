// Offline comparison for one caller-selected, continuous native test window.
// The labels count timestamp stretches, not frames, binds or dispatches.
import assert from 'node:assert/strict';

const fields=['frames','hz','a_count','a_ticks','b_count','b_ticks'];
const schema=['at','queue',...fields].sort();
const policy=[
  'Use every supplied graphics interval in timestamp order. Invalid or duplicate rows fail the entire comparison.',
  'All frames, frequencies, counts and ticks must be positive safe integers.',
  'Per interval require |A-B| <= 2 and |A-B|/(A+B) <= 5% for stretch counts.',
  'Each mean is sum(1000 * ticks / Hz) divided by total stretches for that arm.',
  'Percentage is 100 * (B-A) / A. Negative means B used fewer milliseconds per measured stretch.'
];
const limits=[
  'The caller must independently verify one process, shader identity, PSO selection, ABBA BAAB scheduling, missing marks and complete window coverage.',
  'Balanced counts cannot establish bind order or guarantee equal workloads. Matched weights use min(A count, B count) within each interval for both arms.',
  'Variations across intervals are descriptive. They do not establish FPS, image quality, statistical significance or a causal speedup.'
];

// UTC to a sortable nanosecond string. Date.parse alone normalizes invalid
// days and drops sub-millisecond differences.
function timeKey(stamp){
  const m=typeof stamp==='string'&&/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(stamp);
  const ms=m&&Date.parse(m[1]+'Z');
  assert(m&&Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,19)===m[1],'invalid UTC timestamp');
  return m[1]+'.'+(m[2]??'').padEnd(9,'0');
}

// Decode both queues, including an idle compute record. Eligibility for the
// comparison is checked separately so invalid data cannot be silently dropped.
export function decodePair(line){
  assert(typeof line==='string'&&!/[\n\r]/.test(line.replace(/\r$/,'')),'expected one GPU pair line');
  const match=/^[ \t]*(\S+)[ \t]+INFO[ \t]+larp_gpu::jjam_ab:[ \t]+Jjamppong[ \t]+GPU[ \t]+pair[ \t]+v1[ \t]+queue=(graphics|compute)[ \t]+(.+?)[ \t]*\r?$/.exec(line);
  assert(match,'invalid GPU pair v1 record');
  const row={at:match[1],queue:match[2]};
  timeKey(row.at);
  const parts=match[3].split(/[ \t]+/);
  assert.equal(parts.length,fields.length,'wrong GPU pair field count');
  for(const [i,name] of fields.entries()){
    const pair=/^([a-z_]+)=(\d+)$/.exec(parts[i]);
    assert(pair&&pair[1]===name&&Number.isSafeInteger(+pair[2]),'invalid or misplaced '+name);
    row[name]=+pair[2];
  }
  return row;
}

const round=v=>Number(v.toPrecision(12));
const direction=v=>v<0?'b_shorter':v>0?'b_longer':'equal';
function contrast(a,b){
  // Suppress roundoff at an exact tie when combining different clocks.
  const delta=Math.abs(a-b)<=4*Number.EPSILON*Math.max(a,b)?0:b-a;
  return {aMsPerStretch:round(a),bMsPerStretch:round(b),
    deltaMsPerStretch:round(delta),deltaPct:round(100*delta/a)};
}
function addCount(a,b){
  assert(Number.isSafeInteger(a+b),'unsafe combined stretch count');
  return a+b;
}

export function paired(rows){
  assert(Array.isArray(rows)&&rows.length,'no GPU pair intervals');
  let prior='',aCount=0,bCount=0,aTotal=0,bTotal=0;
  let matched=0,aMatched=0,bMatched=0;
  const samples=[],deltas=[];
  const counts={b_shorter:0,b_longer:0,equal:0};
  for(const [i,r] of rows.entries()){
    const label='GPU pair interval '+(i+1);
    assert(r&&typeof r==='object'&&!Array.isArray(r),label+': missing row');
    assert.deepEqual(Object.keys(r).sort(),schema,label+': wrong fields');
    assert.equal(r.queue,'graphics',label+': expected graphics queue');
    const at=timeKey(r.at);
    assert(at>prior,label+': duplicate or out-of-order timestamp');
    prior=at;
    for(const key of fields)assert(Number.isSafeInteger(r[key])&&r[key]>0,label+': invalid '+key);
    const {a_count:a,b_count:b,hz}=r;
    // The repeating signs +--+-++- have prefix sums in [-1,1]. Two is
    // the widest boundary discrepancy for a contiguous sequence. Also
    // reject large relative skews in short intervals, e.g. one vs three.
    const imbalance=Math.abs(a-b);
    assert(imbalance<=2&&20*imbalance<=addCount(a,b),label+': unbalanced stretch counts');
    aCount=addCount(aCount,a);
    bCount=addCount(bCount,b);
    const aMs=1000*r.a_ticks/hz,bMs=1000*r.b_ticks/hz;
    aTotal+=aMs;
    bTotal+=bMs;
    const weight=Math.min(a,b);
    matched+=weight;
    aMatched+=weight*(aMs/a);
    bMatched+=weight*(bMs/b);
    const stats=contrast(aMs/a,bMs/b);
    counts[direction(stats.deltaPct)]++;
    deltas.push(stats.deltaPct);
    samples.push({...r,...stats});
  }
  const overall=contrast(aTotal/aCount,bTotal/bCount);
  const balanced=contrast(aMatched/matched,bMatched/matched);
  deltas.sort((a,b)=>a-b);
  const n=deltas.length,mid=Math.floor(n/2);
  const consistency={
    counts,pooledDirection:direction(overall.deltaPct),
    unanimousDirection:n>1&&counts[direction(overall.deltaPct)]===n,
    minDeltaPct:deltas[0],medianDeltaPct:n%2?deltas[mid]:round((deltas[mid-1]+deltas[mid])/2),
    maxDeltaPct:deltas[n-1],matchedWeightDeltaPct:balanced.deltaPct,
    directionChangesWithMatchedWeights:direction(overall.deltaPct)!==direction(balanced.deltaPct)
  };
  return {shader:'39f0e9aeb156a61c',queue:'graphics',unit:'ms/stretch',intervals:n,aCount,bCount,
    ...overall,rows:samples,consistency,criteria:[...policy],limits:[...limits],
    performanceVerdict:null,autoAdopt:false};
}

import {readFileSync} from 'node:fs';
import {blocks} from './lmb-gpu-blocks67.mjs';
import {tlasGpu} from './lmb-tlas67-gpu.mjs';

// Only the paired shader experiment uses this labelled PSO pair. The renderer
// logs both labels under a common stage hash, so totals must agree exactly.
export function checkTotals(pairs,precedingEnd,rows){
  assert.equal(pairs.length,rows.length,'incomplete pair coverage');
  const proof=rows.map(({end,graphics:g,compute:c,frames},i)=>{
    const p=pairs[i],target='compute.39f0e9aeb156a61c';
    assert.equal(p.frames,frames,'pair frame count');
    assert.equal(p.hz,g.hz,'pair clock');
    assert(timeKey(p.at)>timeKey(i?rows[i-1].end:precedingEnd)&&timeKey(p.at)<=timeKey(g.at)&&timeKey(g.at)<=timeKey(end),'pair outside report');
    assert(!c.kinds&&!c.total&&!c.entries.length,'unexpected compute queue activity');
    const matches=g.entries.filter(e=>e.key===target);
    assert.equal(matches.length,1,'missing or ambiguous compute group');
    const ticks=matches[0].ticks;
    assert.equal(ticks,addCount(p.a_ticks,p.b_ticks),'group total');
    return {end,frames,ticks,count:addCount(p.a_count,p.b_count)};
  });
  return {precedingEnd,proof,...paired(pairs)};
}

export function auditPair(raw,review){
  const summary=tlasGpu(raw,review);
  const log=raw.toString(),lines=log.split(/\r?\n/);
  const records=lines.filter(line=>line.includes('Jjamppong pair78 ready'));
  assert.equal(records.length,1,'expected exactly one PSO pair');
  const stamp=records[0];
  const m=/^(\S+Z)\s+INFO\s+larp_gpu::pipeline::host: Jjamppong pair78 ready a=0d0cad8a713d8f6add283b4dbadb5fc6 b=72018ea297a5ff237aa595fa578cae5a pattern=ABBABAAB$/.exec(stamp);
  assert(m&&timeKey(m[1])<timeKey(review.window.startUtc),'unexpected or late PSO pair');
  const {precedingEnd,rows}=blocks(log,review.window,{native:true});
  assert.equal(summary.reports,rows.length);
  const pairs=lines.filter(s=>s.includes('larp_gpu::jjam_ab:')).map(decodePair)
    .filter(p=>timeKey(p.at)>timeKey(precedingEnd)&&timeKey(p.at)<=timeKey(rows.at(-1).end));
  return {stamp,...checkTotals(pairs,precedingEnd,rows)};
}

if(import.meta.main){
  const [review,log,...extra]=process.argv.slice(2);
  assert(review&&log&&!extra.length,'expected review.json play.log.err');
  console.log(JSON.stringify(auditPair(readFileSync(log),JSON.parse(readFileSync(review))),null,2));
}
