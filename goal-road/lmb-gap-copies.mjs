// Offline only. Pair the host's render and heapfeed counters from the same
// one-second tick. The heapfeed labels are distances *after* upload staging.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {reviewMinute} from './pilot-minute-review.mjs';
import {parseHeapLine} from './scale-heap.mjs';

const root=join(base,'reports/vram'),lab=join(root,'lmb-gap49');
const encode=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const round=x=>+x.toFixed(6);
const sum=a=>a.reduce((s,x)=>s+x,0);
const render='capture: render interval totals';
const heap="the fed graphics heap's copies by where they lie";
const renderRow=/^(\S+Z)\s+INFO\s+larp_gpu::visual: capture: render interval totals frames=(\d+) pending=(\d+) dropped_count=(\d+) indirect_count=(\d+)$/;
const copyRow=/^(\S+Z)\s+INFO\s+larp_gpu::heapfeed: the fed graphics heap's copies by where they lie /;
const minuteUs=60_000_000;

// host.rs increments frames from the first Present and resets it at each
// render totals line. heapfeed::line uses the same denominator. lie_line()
// can be absent before the first upload; missing evidence is never a zero.
function packets(text){
  assert(text.endsWith('\n'),'incomplete log');
  const rows=[];
  let through=0;
  for(const [i,line] of text.split(/\r?\n/).entries()){
    if(line.includes(render)){
      const m=renderRow.exec(line);
      assert(m,'invalid render packet');
      const [frames,pending,dropped,indirect]=m.slice(2).map(Number);
      const endMs=Date.parse(m[1]);
      assert([frames,pending,dropped,indirect,endMs].every(Number.isSafeInteger)&&frames>0,'invalid frame counter');
      assert(!rows.length||endMs>rows.at(-1).endMs,'reordered render packets');
      through+=frames;
      rows.push({first:through-frames+1,last:through,frames,endMs,pending,dropped,indirect,renderLine:i+1});
    }else if(line.includes(heap)){
      const row=rows.at(-1),m=copyRow.exec(line);
      assert(m&&row&&!row.counts,'orphan or duplicate heapfeed packet');
      const lagMs=Date.parse(m[1])-row.endMs;
      assert(lagMs>=0&&lagMs<100,'unpaired counter timestamps');
      const c=parseHeapLine(line);
      // Preserve the two printed values not returned by the older Atlas parser.
      const [,bytes,blocks]=/within 64 bytes +behind it \((\d+) bytes between\).* make (\d+\.\d) blocks$/.exec(line);
      assert([...Object.values(c),+bytes,+blocks].every(x=>Number.isFinite(x)&&x>=0&&x<2**32));
      assert(+bytes+.5>=c.near-.05,'invalid near-gap bytes');
      row.counts={sends:c.sends,copies:c.copies,overlaps:c.overlap,destinationTouches:c.touch,
        uploadAndDestinationTouches:c.same,gaps1to64:c.near,bytes1to64:+bytes,
        gaps65to4096:c.group,kB65to4096:c.kb,gapsAbove4096:c.far,blocks:+blocks,
        gaps2049to4096Min:c.min,gaps2049to4096Max:c.max};
      row.copyLine=i+1;
      row.lagMs=lagMs;
    }
  }
  return rows;
}

function aggregate(rows,weight){
  assert(rows.length>0,'no packets');
  const weights=rows.map(weight),frames=sum(weights);
  assert(weights.every(n=>n>0&&Number.isFinite(n)));
  const perFrame=Object.fromEntries(Object.keys(rows[0].counts).map(k=>[k,
    round(sum(rows.map((row,i)=>row.counts[k]*weights[i]))/frames)]));
  return {packets:rows.length,frames:round(frames),perFrame};
}

export function summarizeCopies(text,values,window){
  const {first,last,frames,startUtc,endUtc,totalUs,traceHash}=window;
  assert([first,last,frames,totalUs].every(Number.isSafeInteger)&&first>=2&&last>=first&&
    frames===last-first+1&&last<=values.length+1,'bad frame range');
  assert(values.every(x=>Number.isSafeInteger(x)&&x>0&&x<=0xffffffff),'bad frame durations');
  const dt=values.slice(first-2,last-1);
  assert.equal(sha(dt.join('\n')+'\n'),traceHash,'frame hash mismatch');
  assert(sum(dt)===totalUs&&totalUs>=minuteUs&&totalUs-dt.at(-1)<minuteUs,'not the first complete minute');
  const start=Date.parse(startUtc);
  assert(Math.abs((Date.parse(endUtc)-start)*1000-totalUs)<=1000,'window clock mismatch');
  // Present n closes interval values[n-2]. Calculate relative times on the
  // trace, then cross-check UTC independently so lost headers cannot shift it.
  const ticks=[0,0];
  for(const us of values)ticks.push(ticks.at(-1)+us);
  const zero=ticks[first-1],all=packets(text);
  assert(all.at(-1)?.last<=values.length+1,'render totals exceed captured Presents');
  const covered=all.filter(row=>row.last>=first&&row.first<=last);
  assert(covered.length&&covered.at(-1).last>=last,'incomplete minute coverage');
  for(const row of covered){
    assert(row.counts&&row.counts.sends>0,'missing heapfeed counter');
    row.fromUs=ticks[row.first-1]-zero;
    row.toUs=ticks[row.last]-zero;
    row.clockErrorMs=round(row.endMs-start-row.toUs/1000);
    assert(Math.abs(row.clockErrorMs)<100,'Present and packet clocks disagree');
  }
  const full=covered.filter(row=>row.first>=first&&row.last<=last);
  assert(full.length&&sum(full.map(r=>r.frames))>=frames*.90,'insufficient complete packets');
  const a=full[0],b=full.at(-1);
  const complete={...aggregate(full,r=>r.frames),first:a.first,last:b.last,
    renderCounters:{peakPending:Math.max(...full.map(r=>r.pending)),droppedCount:sum(full.map(r=>r.dropped)),
      indirectCount:sum(full.map(r=>r.indirect))},
    fromUs:a.fromUs,toUs:b.toUs,excludedFirstFrames:a.first-first,excludedLastFrames:last-b.last};
  // A second, aligned estimate includes *exactly* the first 60 s in both
  // runs. Only boundary packets need the uniform per-frame assumption.
  const aligned=aggregate(covered,row=>{
    const n=Math.min(row.last,last)-Math.max(row.first,first)+1;
    return row.last>=last?n-(totalUs-minuteUs)/dt.at(-1):n;
  });
  return {window:{first,last,frames,startUtc,endUtc,totalUs,traceHash},complete,
    estimated60s:{...aligned,durationUs:minuteUs},
    firstCounterLine:covered[0].renderLine,lastCounterLine:covered.at(-1).copyLine,
    maxAbsClockErrorMs:Math.max(...covered.map(r=>Math.abs(r.clockErrorMs))),
    maxPairLagMs:Math.max(...covered.map(r=>r.lagMs))};
}

export function checkGapPair(before,after){
  assert.equal(before.balance,'lmb-pad-46');
  assert.equal(sha(encode(before)),'54108e815cfed7fa46d4ee7ce210993c511d442a106b1a0f921698d7dc2820dc');
  assert.deepEqual(after,{...before,balance:'lmb-pad-49',memory:{...before.memory,LARP_HEAP_GAP:'4096'}},
    'only the heap gap and trial ID may change');
}

async function measure(n,trial){
  const id='lmb-pad-'+n,{req,run}=trial;
  const file=join(n===46?join(root,'lmb-refit46'):lab,'review-'+n+'.json');
  const receipt=read(file),review=JSON.parse(receipt),entry=read(join(run,'request.json'));
  assert(entry.equals(encode(req)));
  if(n===46)assert.equal(sha(receipt),'797d563befe1d06455956f2a149a6f955709f3cadaa398751670bc46002dd42b');
  const exit=JSON.parse(read(join(run,'exit.json')));
  assert(exit.code===0&&exit.signal===null,'trial not closed normally');
  assert.deepEqual(review,await reviewMinute(id),'review does not replay');
  const raw=read(join(run,'play.log.err')),times=read(join(run,'frametimes.us'));
  assert.equal(sha(raw),review.logHash,'unexpected log changes');
  const rows=times.toString().split(/\r?\n/);
  assert.equal(rows.pop(),'');
  assert(rows.every(x=>/^[1-9]\d*$/.test(x)));
  return {id,requestedGapBytes:n===46?2048:4096,requestSHA256:sha(entry),reviewSHA256:sha(receipt),
    logSHA256:sha(raw),framesSHA256:sha(times),...summarizeCopies(raw.toString(),rows.map(Number),review.window)};
}

export async function audit(){
  const control=location('lmb-pad-46'),candidate=location('lmb-pad-49');
  checkGapPair(control.req,candidate.req);
  const runs=[await measure(46,control),await measure(49,candidate)];
  const delta=key=>{
    const [a,b]=runs.map(run=>run[key].perFrame);
    return Object.fromEntries(Object.keys(a).filter(k=>!k.endsWith('Min')&&!k.endsWith('Max'))
      .map(k=>[k,round(b[k]-a[k])]));
  };
  return {runs,delta49Minus46:{completePerFrame:delta('complete'),estimated60sPerFrame:delta('estimated60s')},
    notes:[
      'Complete uses whole render packets inside the reviewed frame range. The first and last included times can differ between runs.',
      'Estimated60s uses the same first 60 seconds from each trace. Boundary packets assume uniform per-frame rates and the final interval is prorated.',
      'One-second counters reset at each report. Rates are weighted by Present counts. Source values are rounded independently to 0.1 per frame, except whole bytes1to64.',
      'Render dropped_count and indirect_count are raw event totals for whole packets. They are not missing Presents, and pending is a snapshot. No affected packets are silently removed.',
      'Distances are measured within each send after staging. A block starts at the first copy or a gap over 4096 bytes. Upload touches are a subset of destination touches.',
      'kB means 1000 gap bytes. Min and max bound the 2049 to 4096 byte subset, without proving which gaps could be bridged. They do not measure bytes transferred.',
      'Gap values come from the baseline default and requested override. Queue waits, frame-time savings and visual equivalence cannot be inferred from these counters.'
    ]};
}
if(import.meta.main){
  const [op,...extra]=process.argv.slice(2);
  assert(!extra.length&&['write','verify'].includes(op),'expected write or verify');
  const result=await audit(),file=join(lab,'copies-46-49.json'),data=encode(result);
  if(op==='write'&&!existsSync(file))fresh(file,data);
  else assert(read(file).equals(data),'copy diagnostics differ');
  console.log(JSON.stringify(result.delta49Minus46));
}
