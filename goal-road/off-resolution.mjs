// Offline only. Compare recorded MRT examples against the four recurring
// layouts in play-off's 2026-12-15 05:04:16Z taau run through line 4040.
// OffBinding deduplicates shapes BEFORE recording kind (draw.rs:10095–10106).
// Retain the observed alternate first writers, and count each kind separately.
import {createHash} from 'node:crypto';
import {closeSync,fstatSync,lstatSync,openSync,readSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseOffResults} from './offresults.mjs';
import {summarize} from '../goal-amd11/telemetry.mjs';

const layouts=[
  ['29,28,28,28,34,28,0,0',['mesh','indirect']],
  ['29,28,34,0,0,0,0,0',['indirect']],
  ['29,28,28,28,28,28,0,0',['mesh','direct','indexed']],
  ['41,61,61,0,0,0,0,0',['mesh','indexed']],
];
const ready="larp_gpu::pipeline::make: pipelines: the title's render phases are built";
const tier="larp_gpu::rt: host ray tracing: the device's ray-tracing tier tier=1.1";
const on=/^larp_gpu::rt: host ray tracing: on, the triangles' positions are copied into a pool mb=[1-9]\d*$/;
const shadow=/^larp_gpu::shadow_report: Jjamppong shadow commands shader=[0-9a-f]{16} family=\w+ host=(\d+) empty=\d+ skipped=\d+ direct=(\d+) indirect=(\d+) fallback=\d+ lean=\d+ unbuilt=\d+$/;
const output='3840x2160';
const inc=(obj,k)=>{obj[k]=(obj[k]??0)+1;};
const seconds=ns=>Number(ns)/1e9;
const utc=ns=>new Date(Number(ns/1_000_000_000n)*1000).toISOString().slice(0,19)+'.'+String(ns%1_000_000_000n).padStart(9,'0')+'Z';
function stamp(s){
  const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(s);
  const ms=m?Date.parse(m[1]+'Z'):NaN;
  if(!Number.isFinite(ms)||ms<0||new Date(ms).toISOString().slice(0,19)!==m[1])throw Error('Invalid UTC');
  return BigInt(ms)*1_000_000n+BigInt((m[2]??'').padEnd(9,'0'));
}

// UTC bounds select positive post-ready samples. Keep the entire frozen
// prefix for startup, routing transitions, malformed markers and GPU faults.
export function offResolution(err,{fromUtc=null,toUtc=null}={}){
  if(typeof err!=='string')throw TypeError('Expected stderr text');
  const from=fromUtc===null?null:stamp(fromUtc),to=toUtc===null?null:stamp(toUtc);
  if(from!==null&&to!==null&&from>=to)throw Error('Invalid UTC interval');
  const routes=parseOffResults(err), t=summarize({err});
  const held=new Set(),hold=s=>held.add(s);
  if(routes.anomalies.count)hold('invalid_route_or_draw_marker');
  if(t.gpuFault.detected)hold('gpu_fault');
  if(routes.fg.status!=='no_request_or_route_in_samples'||t.observed.fgGenerated||t.observed.fg||
      /frame generation: (?:on|running|active)\b|frame generation \S+ \d+x: per second/i.test(err))hold('fg_not_excluded');
  if(routes.upscaler.status!=='mode_6_layer_not_requested'||t.observed.fsr.errors||
      /Jjamppong FSR dispatch|FSR:.*upscaler context made/i.test(err))hold('external_upscaler_not_excluded');
  if(t.observed.rt!==true||t.observed.rtTier!=='1.1'||t.warnings.includes('rt_resource_warning')||
      /host ray tracing: (?:LARP_RT=off|off|needs tier)\b/.test(err))hold('rt_not_verified');
  if(t.shadows.invalidRows)hold('unknown_shadow_commands');
  const p=routes.presentation;
  if(!p.samples||p.mismatches||p.swap[output]!==p.samples)hold('output_not_consistently_4k');
  const groups=new Map(),presents=[],shadows=[],drawSizes={},matchedSizes={};
  const presentationIds=new Set(),outsideUtc=new Set();
  const formats=layouts.map(([colors,kinds])=>({colors:colors.split(',').map(Number),depth:20,
    kinds:Object.fromEntries(kinds.map(k=>[k,{}])),sizes:{}}));
  let rtTier=null,rtOn=null,route=null,built=null,ignored=0,unmatched=0,excluded=0;
  let lastPresentation=null;
  const lines=err.split(/\r?\n/);
  for(const line of lines){
    if(!line.includes(ready)&&!line.includes('larp_gpu::rt: host ray tracing:')&&
       !/Jjamppong (?:MRT candidate|presentation route|upscaler route|shadow commands)/.test(line))continue;
    const m=/^(\S+) +INFO +(.+)$/.exec(line);
    if(!m){hold('invalid_marker_header');continue;}
    let time;
    try{time=stamp(m[1]);}catch{hold('invalid_marker_utc');continue;}
    const body=m[2];
    if(body===tier){if(rtTier!==null)hold('repeated_rt_init');rtTier=time;continue;}
    if(on.test(body)){if(rtOn!==null)hold('repeated_rt_init');rtOn=time;continue;}
    if(body.startsWith('vodka::hooks: Jjamppong upscaler route ')){route??=time;continue;}
    if(body===ready||body.startsWith(ready+',')){built=time;continue;}
    if(built===null||time<built||(from!==null&&time<from)||(to!==null&&time>=to)){
      if(body.includes('MRT candidate'))ignored++;
      // Do not let a positive window borrow partial groups across either
      // UTC boundary. Ignore groups wholly outside the post-ready window.
      if(built!==null&&time>=built){
        const id=/Jjamppong (?:presentation route frame|MRT candidate present_counter)=(\d+) /.exec(body);
        if(id)outsideUtc.add(+id[1]);
      }
      continue;
    }
    if(body.includes('Jjamppong presentation route')){
      const frame=Number(body.match(/ frame=(\d+) /)?.[1]);
      if(frame%61!==0||lastPresentation!==null&&(frame!==lastPresentation+61||time<=presents.at(-1)))
        hold('irregular_presentation_samples');
      presentationIds.add(frame);
      lastPresentation=frame;presents.push(time);continue;
    }
    if(body.includes('Jjamppong shadow commands')){
      const row=shadow.exec(body);
      if(!row||!row.slice(1).every(v=>Number.isSafeInteger(+v)))hold('invalid_shadow_record');
      else if(+row[1]>0&&(+row[2]>0||+row[3]>0))shadows.push(time);
      continue;
    }
    if(!body.includes('Jjamppong MRT candidate'))continue;
    // Reuse all extent, float, scissor, viewport, swap and format checks.
    const one=parseOffResults(line).mrt.qualified;
    if(one.samples!==1){excluded++;continue;}
    const size=Object.keys(one.sizes)[0],kind=Object.keys(one.kinds)[0];
    inc(drawSizes,size);
    const counter=Number(body.match(/ present_counter=(\d+) /)[1]);
    const colors=body.match(/ color_fmts=\[([^\]]+)\]$/)[1].replaceAll(' ','');
    const slot=layouts.findIndex(([fmt,kinds])=>fmt===colors&&kinds.includes(kind));
    if(slot<0||!body.includes(' depth_fmt=20 ')){unmatched++;continue;}
    inc(matchedSizes,size);inc(formats[slot].sizes,size);inc(formats[slot].kinds[kind],size);
    const g=groups.get(counter)??{counter,time,last:time,slots:new Set(),sizes:new Set(),primary:new Set()};
    if(g.slots.has(slot))hold('repeated_layout_in_counter');
    if(time<g.time)g.time=time;
    if(time>g.last)g.last=time;
    g.slots.add(slot);g.sizes.add(size);
    if(kind===layouts[slot][1][0])g.primary.add(slot);
    groups.set(counter,g);
  }
  const atLimit=routes.mrt.atSampleLimit;
  if(atLimit||excluded||unmatched)hold('ambiguous_or_unmatched_draws');
  const all=[...groups.values()].sort((a,b)=>a.counter-b.counter);
  const first=all[0],last=all.at(-1);
  if(built===null||!routes.readyLine||!t.observed.renderReady)hold('missing_render_ready');
  if(!first||[rtTier,rtOn,route].some(v=>v===null||v>first.time))hold('missing_startup_evidence');
  const buckets=Array.from({length:3},()=>({complete:0,dominant:[0,0,0,0],presentations:0,shadowRows:0}));
  const start=from??first?.time,end=to??last?.last;
  const span=start!==undefined&&end!==undefined?end-start:0n;
  const bucket=a=>buckets[span>0n?Math.max(0,Math.min(2,Math.floor(3*Number(a-start)/Number(span)))):0];
  const completeBySize={},gaps=[];
  let maxGap=0;
  for(const [i,g] of all.entries()){
    if(i&&g.time<=all[i-1].last)hold('counter_time_order');
    if(i&&g.counter!==all[i-1].counter+61&&gaps.length<8)
      gaps.push({after:all[i-1].counter,before:g.counter});
    if(g.last-g.time>1_000_000_000n)hold('spread_counter');
    if(i)maxGap=Math.max(maxGap,seconds(g.time-all[i-1].time));
    if(g.slots.size!==layouts.length||g.sizes.size!==1){hold('incomplete_or_mixed_counter');continue;}
    inc(completeBySize,[...g.sizes][0]);
    const b=bucket(g.time);b.complete++;
    for(const k of g.primary)b.dominant[k]++;
  }
  const possible=first?(last.counter-first.counter)/61+1:0;
  const range=first?seconds(last.last-first.time):0;
  // Coverage only. A sampled counter is not a draw-to-Present join.
  // An interior draw gap already fails the span check. Also check both
  // endpoints and whole shifted sequences, even with equal sample counts.
  if(!first||range<60||possible!==all.length||maxGap>10||
    seconds(first.time-start)>10||seconds(end-last.last)>10)hold('sparse_or_short_draw_coverage');
  else if(presentationIds.size!==groups.size||all.some(g=>!presentationIds.has(g.counter)))
    hold('presentation_draw_counter_mismatch');
  if([...outsideUtc].some(id=>presentationIds.has(id)||groups.has(id)))hold('counter_crosses_utc_boundary');
  function temporal(samples,key){
    if(!first)return;
    let prev=first.time;
    for(const time of samples){
      if(time<first.time||time>last.last)continue;
      if(seconds(time-prev)>10)hold('sparse_'+key);
      bucket(time)[key]++;
      prev=time;
    }
    if(seconds(last.last-prev)>10)hold('sparse_'+key);
  }
  temporal(presents,'presentations');
  temporal(shadows,'shadowRows');
  if(buckets.some(b=>!b.presentations||!b.shadowRows||!b.complete||b.dominant.includes(0)))
    hold('insufficient_temporal_overlap');
  const extents=Object.keys(drawSizes);
  if(extents.length!==1)hold(extents.length?'mixed_extents':'no_draws');
  return {
    status:routes.anomalies.count?'unverified':extents.length>1?'mixed_extents':
      held.size?'unverified':'repeated_matched_extent',
    candidate:held.size?null:extents[0],native4kConfirmed:null,reasons:[...held],
    scope:{fromUtc,toUtc,firstUtc:first?utc(first.time):null,lastUtc:last?utc(last.last):null,
      spanSeconds:range,maxGapSeconds:maxGap,firstCounter:first?.counter??null,lastCounter:last?.counter??null,
      counters:all.length,possibleCounters:possible,missingCounters:possible-all.length,gapExamples:gaps,completeBySize,thirds:buckets},
    drawSizes,matchedSizes,formats,excluded,unmatched,ignored,limitHitsInPrefix:atLimit,
    controls:{route:routes.upscaler,fg:routes.fg.status,presentationSamples:presents.length,
      swapInPrefix:p.swap,rtEnabled:t.observed.rt,rtTier:t.observed.rtTier,hostShadowRows:shadows.length,
      malformed:routes.anomalies.count,gpuFault:t.gpuFault.detected},
    limits:[
      'Post-ready command examples only. Matching layouts and first writers are proxies, not proof of the primary pass, constant resolution, gameplay or native output.',
      'Every 61st counter can contribute up to 12 distinct shapes. Locks can skip draws. Indirect commands may run zero draws. No draw-to-Present or GPU-execution join.',
      'Requires 60 s, contiguous sampled counters, gaps <=10 s and all four dominant signatures, presentation and RT command evidence in each third. These are local screening rules.',
      'Startup and conflicting controls use the whole frozen prefix. Positive draws and shadow and presentation counts use the UTC selection [from,to).'
    ],
  };
}

// A copied prefix can be replayed against the same original after it grew.
export function readFrozen(path,throughLine=null){
  if(!path||/^[\\/]{2}|^[a-z]+:\/\//i.test(path)||/^[\\/]{2}/.test(resolve(path))||
     !lstatSync(path).isFile()||throughLine!==null&&(!Number.isSafeInteger(throughLine)||throughLine<1))throw Error('Invalid input');
  const fd=openSync(path,'r');
  try{
    const st=fstatSync(fd);
    if(!st.isFile()||!st.size||st.size>128*1024*1024)throw Error('Invalid log size');
    const b=Buffer.alloc(st.size);
    for(let i=0;i<b.length;){
      const n=readSync(fd,b,i,b.length-i,i);
      if(!n)throw Error('Short read');
      i+=n;
    }
    let end=b.length;
    if(throughLine!==null){
      end=0;
      for(let n=0;n<throughLine;n++){
        end=b.indexOf(10,end)+1;
        if(!end)throw Error('Incomplete prefix');
      }
    }
    if(b[end-1]!==10)throw Error('Incomplete line');
    const bytes=b.subarray(0,end);
    return {err:new TextDecoder('utf8',{fatal:true}).decode(bytes),
      prefix:{throughLine,bytes:end,sha256:createHash('sha256').update(bytes).digest('hex')}};
  }finally{closeSync(fd);}
}
if(import.meta.main){
  try{
    const [path,...args]=process.argv.slice(2),opts={};
    for(let i=0;i<args.length;i+=2){
      if(!['--from','--to','--through-line'].includes(args[i])||!args[i+1]||args[i] in opts)throw Error();
      opts[args[i]]=args[i+1];
    }
    const n=opts['--through-line'];
    if(n&&!/^[1-9]\d*$/.test(n))throw Error();
    const {err,prefix}=readFrozen(path,n?Number(n):null);
    console.log(JSON.stringify({prefix,...offResolution(err,{fromUtc:opts['--from'],toUtc:opts['--to']})},null,2));
  }catch{
    console.error('Expected a complete local stderr log. Usage: node off-resolution.mjs <play.log.err> [--through-line N] [--from UTC] [--to UTC]');
    process.exitCode=1;
  }
}
