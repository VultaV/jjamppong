// Read-only decoder of bench-road/crates/larp-gpu/src/cardzones.rs:862-982.
// Do not fold the nested "between lists" labels back into queue totals.
import {readFileSync} from 'node:fs';

const card="the card's time by what ran (LARP_CARD_TIMES)";
const stood='the time submissions stood sent and not begun (LARP_CARD_TIMES)';
const stages="; the draws of all pipelines by their last stage's program (the pixel program where there is one), the heaviest thirty of ";
const header=/^, per frame over ([1-9]\d{0,8}) frames: graphics queue (\d{1,9}\.\d\d) ms in (\d{1,9}) kinds, compute queue (\d{1,9}\.\d\d) ms in (\d{1,9}) kinds, (\d{1,10}\.\d) marks not taken \(list full\); the heaviest as ms a frame \(stretches a frame, the longest stretch in ms\): ?/;
const waits=/^, per frame over ([1-9]\d{0,8}) frames, by the waits put on their queue ahead of them: /;
const wait=/^(no wait put on the queue|behind a wait for the (?:copy queue|other queue|relay's fetch)|behind waits of several kinds)( \(compute queue\))? (\d{1,9}\.\d{3}) ms in (\d{1,9}\.\d) stretches, of them (\d{1,9}\.\d{3}) ms in (\d{1,9}\.\d) before a submission sent under 1 ms before the list ahead of it ended or after; (\d{1,9}\.\d) were sent before that, by (\d{1,9}\.\d\d) ms on average and (\d{1,9}\.\d\d) at most$/;
const tag=' (compute queue)';
const round=v=>Number(v.toFixed(6));
const check=(cond,line)=>{if(!cond)throw Error('Malformed card timing report at line '+line);};

// Compare at nanosecond precision. Do not silently coerce local or invalid dates.
function utc(s){
  const m=typeof s==='string'&&s.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/);
  if(!m||!Number.isFinite(Date.parse(m[1]+'Z'))||new Date(m[1]+'Z').toISOString().slice(0,19)!==m[1])
    throw Error('Expected valid ISO UTC timestamp');
  return m[1]+'.'+(m[2]??'').padEnd(9,'0')+'Z';
}

function ranking(text,line,isStage){
  const parts=text?text.split('; '):[];
  check(parts.length<=(isStage?30:40),line);
  let prior=Infinity;
  return parts.map(part=>{
    const m=part.match(isStage?/^(.{1,1024}) (\d{1,9}\.\d{3})$/
      :/^(.{1,1024}) (\d{1,9}\.\d{3}) \((\d{1,9}\.\d), (\d{1,9}\.\d{3})\)$/);
    check(m&&+m[2]<=prior&&!/[;\x00-\x1f\\]/.test(m[1])&&m[1]===m[1].trim(),line);
    prior=+m[2];
    if(isStage)return {name:m[1],ms:+m[2]};
    const compute=m[1].endsWith(tag);
    const name=compute?m[1].slice(0,-tag.length):m[1];
    const gap=name==='between lists'||name.startsWith('between lists: ');
    return {name,queue:compute?'compute':'graphics',gap,ms:+m[2],count:+m[3],max:+m[4]};
  });
}

function primary(text,line,at){
  const m=header.exec(text);
  check(m,line);
  const split=text.slice(m[0].length).split(stages);
  check(split.length===2,line);
  const draw=split[1].match(/^(\d{1,9}) as ms a frame: ?(.*)$/);
  check(draw,line);
  const ranked=ranking(split[0],line,false),lastStage=ranking(draw[2],line,true);
  const graphics={ms:+m[2],kinds:+m[3]},compute={ms:+m[4],kinds:+m[5]};
  check(lastStage.length===Math.min(30,+draw[1]),line);
  for(const [q,v] of Object.entries({graphics,compute})){
    const n=ranked.filter(r=>r.queue===q&&!r.gap).length;
    check((v.kinds>0||v.ms===0)&&n<=v.kinds&&(ranked.length===40||n===v.kinds),line);
  }
  return {at,frames:+m[1],graphics,compute,missed:+m[6],ranked,lastStage,drawKinds:+draw[1]};
}

// The embedded "after; " belongs to the record. Only the other semicolon
// separates records. Different wait masks can share the same display name.
function companion(text,line,report){
  const m=waits.exec(text);
  check(m&&report&&!report.waits&&report.frames===+m[1],line);
  const parts=text.slice(m[0].length).split(/; (?=no wait |behind )/);
  check(parts.length<=16,line);
  report.waits=parts.map(part=>{
    const w=wait.exec(part);
    check(w&&+w[5]<=+w[3]&&+w[6]<=+w[4]&&+w[8]<=+w[9],line);
    return {name:w[1],queue:w[2]?'compute':'graphics',ms:+w[3],count:+w[4],lateMs:+w[5]};
  });
}

function queueSummary(rows,q,frames){
  const withMarks=rows.filter(r=>r[q].kinds>0);
  const present=withMarks.reduce((a,r)=>a+r.frames,0);
  const sum=withMarks.reduce((a,r)=>a+r.frames*r[q].ms,0);
  return {reportsWithKinds:withMarks.length,framesWithKinds:present,framesWithoutKinds:frames-present,
    reportedMsPerFrame:present?round(sum/frames):null,msPerFrameWhenReported:present?round(sum/present):null};
}

// Every denominator includes frames in which a label did not make the
// printed cut. Half a unit in the last decimal is removed for a conservative
// bound on attributed time. A stretch also includes intervening work.
function group(rows,frames,kind){
  const byName=new Map();
  for(const r of rows){
    const items=kind==='lastStage'?r.lastStage:kind==='submitWait'?(r.waits??[]):
      r.ranked.filter(x=>x.gap===(kind==='gap'));
    const seen=new Set();
    for(const x of items){
      const key=[x.queue,x.name].join('|');
      let v=byName.get(key);
      if(!v){
        v={name:x.name,queue:x.queue,seenFrames:0,reports:0,sum:0,min:0,max:0,events:0,late:0};
        byName.set(key,v);
      }
      if(!seen.has(key)){seen.add(key);v.reports++;v.seenFrames+=r.frames;}
      v.sum+=x.ms*r.frames;
      v.min+=Math.max(0,Math.round(x.ms*1000)*2-1)*r.frames;
      if(x.count!==undefined)v.events+=x.count*r.frames;
      if(x.lateMs!==undefined)v.late+=x.lateMs*r.frames;
      if(x.max!==undefined)v.max=Math.max(x.max,v.max);
    }
  }
  return [...byName.values()].sort((a,b)=>b.sum-a.sum||a.name.localeCompare(b.name)).map(v=>({
    name:v.name,...(v.queue?{queue:v.queue}:{}),reports:v.reports,framesListed:v.seenFrames,
    printedContributionMsPerFrame:round(v.sum/frames),
    lowerBoundMsPerFrame:Math.floor(v.min*500/frames)/1e6,
    ...(kind==='lastStage'?{}:{listedStretchesPerFrame:round(v.events/frames)}),
    ...(['work','gap'].includes(kind)?{longestListedMs:v.max}:{}),
    ...(kind==='submitWait'?{listedLateMsPerFrame:round(v.late/frames)}:{}),
  }));
}

export function cardTimes(text,{fromUtc,toUtc}={}){
  const from=fromUtc===undefined?null:utc(fromUtc);
  const to=toUtc===undefined?null:utc(toUtc);
  if(from&&to&&from>=to)throw Error('Expected increasing UTC bounds');
  const rows=[];
  let current,prior,primaryCount=0;
  for(const [i,raw] of text.split(/\r?\n/).entries()){
    if(!raw.includes('LARP_CARD_TIMES'))continue;
    const line=i+1;
    const s=raw.replace(/\x1b\[[0-9;]*m/g,'').trim();
    const prefix=s.match(/^(\S+)\s+INFO\s+larp_gpu::cardzones:\s+/);
    const body=prefix?s.slice(prefix[0].length):s;
    if(!body.startsWith(card)&&!body.startsWith(stood)){
      // Companion CPU, descriptor and copy lines have their own grammar.
      check(!s.includes(card)&&!s.includes(stood)&&!prefix,line);
      continue;
    }
    const at=prefix?prefix[1]:null;
    const stamp=at?utc(at):null;
    check(stamp||(!from&&!to),line);
    check(body.length<=65536,line);
    if(body.startsWith(stood)){
      companion(body.slice(stood.length),line,current);
      continue;
    }
    check(!prior||!stamp||stamp>=prior,line);
    prior=stamp;
    current=primary(body.slice(card.length),line,at);
    primaryCount++;
    if((!from||stamp>=from)&&(!to||stamp<to))rows.push(current);
  }
  const frames=rows.reduce((a,r)=>a+r.frames,0);
  if(!frames)return {status:'no_reports',reports:0,frames:0,primaryCount};
  const missing=rows.reduce((a,r)=>a+r.frames*r.missed,0);
  const coverage={top40FullReports:rows.filter(r=>r.ranked.length===40).length,
    top30TruncatedReports:rows.filter(r=>r.drawKinds>30).length,
    submissionWaitReports:rows.filter(r=>r.waits).length};
  return {status:'ok',reports:rows.length,frames,primaryCount,firstReportUtc:rows[0].at,lastReportUtc:rows.at(-1).at,
    coverage,queues:{graphics:queueSummary(rows,'graphics',frames),compute:queueSummary(rows,'compute',frames)},
    missingMarks:{reportedPerFrame:round(missing/frames),reportsAbovePrintedZero:rows.filter(r=>r.missed>0).length,
      scope:'Both queues combined. Rounded to tenths per frame; printed zero does not prove no overflow.'},
    work:group(rows,frames,'work'),betweenLists:group(rows,frames,'gap'),
    lastStageDraws:group(rows,frames,'lastStage'),submittedWaits:group(rows,frames,'submitWait'),
    limits:[
      'UTC bounds select whole reports by end timestamp [from,to). Wait rows follow the associated main report.',
      'Queue times may overlap. No copy-queue timestamps. A zero-kind report can be inactive or unmeasured.',
      'Top 40 work and gap rows and top 30 draw programs are censored. Bounds cover attributed stretches, including later work up to the next mark.',
      'Gaps and wait subsets overlap. They are outside queue totals. Last-stage draws regroup existing work across both queues.',
      'Printed marks missed on full lists are charged to the previous mark. No FPS or end-to-end timing is inferred.',
    ]};
}

if(import.meta.main){
  try{
    const [file,fromUtc,toUtc,...rest]=process.argv.slice(2);
    if(!file||rest.length)throw Error('usage');
    console.log(JSON.stringify(cardTimes(readFileSync(file,'utf8'),{fromUtc,toUtc}),null,2));
  }catch(e){
    const error=/^(Malformed card timing report at line \d+|Expected (valid ISO UTC timestamp|increasing UTC bounds))$/.test(e.message)?
      e.message:'Expected readable log file and optional UTC start and end';
    console.log(JSON.stringify({error}));
    process.exitCode=1;
  }
}
