// Offline companion to reviewMinute. The caller verifies the engine, launch
// recipe, TLAS flag and frame trace. This pass binds the reviewed log by hash.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {blocks} from './lmb-gpu-blocks67.mjs';
import {cardTimes} from './card-times.mjs';

const build='layer: ray-tracing structure builds';
const shaders={
  shadow002e:'002e93a6cc2aa355',shadow96cc:'96ccb14ef981fd85',
  compute39f0:'39f0e9aeb156a61c',reflection34fb:'34fb51b8a0312e82',
  gather2dc3:'2dc364df5d3278b8',gather940c:'940c2635dc1312f4'
};
const round=n=>+n.toFixed(6);
const sum=a=>a.reduce((s,n)=>s+n,0);
const limits=[
  'Whole card intervals inside the reviewed minute by UTC. Reports can lag Present. GPU timestamps add overhead.',
  'RT build is a rounded top-40 stretch for both BLAS and TLAS, including intervening work. It cannot isolate TLAS cost.',
  'Shader ticks belong to compute on the graphics queue. A missing optional key anywhere gives null. Programs below 25 us/frame may be censored.',
  'Children already contribute to graphics totals. Gaps and copy waits can overlap. No additive savings or GPU critical path follows from these timings.',
  'A printed zero for missing marks is rounded. Request, flag activation, frame trace and image quality need independent checks.'
];

function checkReview(log,{window:w,native:n,events,dispatches,logHash}){
  assert.equal(createHash('sha256').update(log).digest('hex'),logHash,'log hash mismatch');
  assert(n?.extent==='3840x2160'&&n.rtTier==='1.1'&&n.requestedCap===30&&dispatches===0&&
    n.fg==='no_request_or_route_in_samples'&&n.route==='mode_6_layer_not_requested','expected native 4K RT');
  const lo=Date.parse(w.startUtc),hi=Date.parse(w.endUtc);
  assert(w.targetFps===30&&Number.isSafeInteger(w.totalUs)&&w.totalUs>=60e6&&
    w.totalUs-60e6<w.maxMs*1000+1&&Math.abs(hi-lo-w.totalUs/1000)<1&&
    w.frames===w.last-w.first+1&&w.frames>0,'expected one complete minute');
  const recorded=[...log.toString().matchAll(/^(\S+Z)\s+INFO\s+larp_hle::modules::gameinput::bench: Jjamppong camera minute v1 event="([a-z_]+)" frame=(\d+) elapsed_ms=(\d+)\r?$/gm)]
    .map(([,stamp,name,frame,ms])=>({name,frame:+frame,ms:+ms,utc:Date.parse(stamp)}));
  assert.deepEqual(recorded,events,'camera events disagree with review');
  assert.deepEqual(events.map(e=>e.name),['armed','begin','right','right_end','left','left_end','done']);
  assert(events[1].frame+1===w.first&&Math.abs(events[1].utc-lo)<180&&
    events.at(-1).frame>w.last&&events.at(-1).utc>=hi,'camera window mismatch');
}

// Keep the top-40 list and any companion waits attached to their own queue
// samples. The tick partition itself only exposes aggregate layer time.
function cardIndex(text){
  const index=new Map();
  let lines;
  for(const s of text.split(/\r?\n/)){
    if(s.includes("larp_gpu::cardzones: the card's time by what ran (LARP_CARD_TIMES)")){
      const end=s.split(' ',1)[0];
      assert(!index.has(end),'duplicate card timestamp');
      lines=[s];
      index.set(end,lines);
    }else if(s.includes('larp_gpu::cardzones: the time submissions stood sent and not begun (LARP_CARD_TIMES)')){
      assert(lines,'unpaired wait report');
      lines.push(s);
    }
  }
  return index;
}
function interval(start,{end,frames,graphics:g,compute:c},lines){
  const dt=Date.parse(end)-Date.parse(start);
  assert(dt>=4500&&dt<=6500,'missing or irregular five-second report');
  assert(Date.parse(g.at)>Date.parse(start)&&Date.parse(end)-Date.parse(g.at)<100,'GPU samples out of sync');
  assert(c.kinds===0&&c.stretches===0&&c.total===0,'unexpected second queue');
  const card=cardTimes(lines.join('\n'));
  assert(card.reports===1&&card.frames===frames&&card.firstReportUtc===end);
  assert.equal(card.missingMarks.reportsAbovePrintedZero,0,'lost GPU marks');
  const find=(items,name)=>items.find(x=>x.queue==='graphics'&&x.name===name);
  const rt=find(card.work,build);
  // A gap label such as "between lists: ... after layer: ..." may contain
  // the same text. Count only standalone items in the ranked work list.
  const ranked=lines[0].split('the longest stretch in ms): ')[1].split('; ');
  assert(rt?.printedContributionMsPerFrame>0&&rt.listedStretchesPerFrame>0&&
    ranked.filter(s=>s.startsWith(build+' ')).length===1,'missing or duplicated RT build stretch');
  const ms=ticks=>ticks*1000/g.hz/frames;
  const ticks=Object.fromEntries(g.entries.filter(e=>e.stage==='compute').map(e=>[e.hash,e.ticks]));
  const costs={graphics:ms(g.total),draw:ms(g.draw),compute:ms(g.compute),layer:ms(g.layer),other:ms(g.other),
    rtBuild:rt.printedContributionMsPerFrame,
    betweenLists:find(card.betweenLists,'between lists')?.printedContributionMsPerFrame??null,
    copyWait:find(card.submittedWaits,'behind a wait for the copy queue')?.printedContributionMsPerFrame??null};
  assert(costs.rtBuild<=costs.layer+0.000501,'RT build exceeds layer total');
  for(const [name,hash] of Object.entries(shaders))costs[name]=ticks[hash]?ms(ticks[hash]):null;
  for(const key of ['shadow002e','shadow96cc','compute39f0'])assert(costs[key]>0,'missing compute group '+key);
  costs.shadowPair=costs.shadow002e+costs.shadow96cc;
  return {start,end,frames,hz:g.hz,computeTicks:ticks,rtStretchesPerFrame:rt.listedStretchesPerFrame,msPerFrame:costs};
}

export function tlasGpu(log,review){
  checkReview(log,review);
  const {id,exe,logHash,window:w}=review;
  const text=log.toString(),index=cardIndex(text);
  const raw=blocks(text,w,{native:true});
  let start=raw.precedingEnd;
  const rows=raw.rows.map(row=>{
    const data=interval(start,row,index.get(row.end));
    start=row.end;
    return data;
  });
  const frames=sum(rows.map(r=>r.frames));
  assert(Date.parse(raw.precedingEnd)-Date.parse(w.startUtc)<=6500&&
    Date.parse(w.endUtc)-Date.parse(start)<=6500&&frames<=w.frames,'incomplete minute coverage');
  const weighted=fn=>rows.every(r=>Number.isFinite(fn(r)))?
    round(sum(rows.map(r=>fn(r)*r.frames))/frames):null;
  const msPerFrame=Object.fromEntries(Object.keys(rows[0].msPerFrame).map(k=>[k,weighted(r=>r.msPerFrame[k])]));
  return {id,exe,logHash,window:w,reports:rows.length,frames,msPerFrame,
    rtStretchesPerFrame:weighted(r=>r.rtStretchesPerFrame),rows,limits:[...limits]};
}

if(import.meta.main){
  const [review,log,...rest]=process.argv.slice(2);
  assert(review&&log&&!rest.length,'expected review.json play.log.err');
  console.log(JSON.stringify(tlasGpu(readFileSync(log),JSON.parse(readFileSync(review))),null,2));
}
