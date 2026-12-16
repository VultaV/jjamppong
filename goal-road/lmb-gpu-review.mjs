// Re-read v1 GPU sums alongside the original top-40 report. Offline only.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {wholeReports} from './pilot-latency.mjs';
import {location} from './pilot-review.mjs';
import {byEngine,timedGroups} from './pilot-quality.mjs';
import {metrics} from './lmb-anchor-metrics.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
const labels=JSON.parse(read(fileURLToPath(new URL('lmb-pass-labels.json',import.meta.url))));
const names=['graphics','compute'];
const keys='frames hz kinds stretches total draw compute fsr layer other min_us draw_tail compute_tail fsr_errors'.split(' ');
const tags=['draw','compute','fsr','layer','other'];
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const round=n=>+n.toFixed(6);
const number=s=>{assert(/^\d+$/.test(s)&&Number.isSafeInteger(+s),'invalid GPU integer');return +s};
const primary=/^(\S+Z)\s+INFO\s+larp_gpu::cardzones: the card's time by what ran \(LARP_CARD_TIMES\), per frame over (\d+) frames: graphics queue (\d+\.\d\d) ms in (\d+) kinds, compute queue (\d+\.\d\d) ms in (\d+) kinds,/;
export function decode(line){
 const m=/^(\S+Z)\s+INFO\s+larp_gpu::jjam_sums: Jjamppong GPU sums v1 queue=(graphics|compute) (.*) entries=(\S+)$/.exec(line);
 assert(m&&Number.isFinite(Date.parse(m[1])),'invalid sums row');
 const pieces=m[3].split(' ');
 assert.equal(pieces.length,keys.length);
 const data={at:m[1],queue:m[2],entries:[]};
 for(const [i,k] of keys.entries()){
   assert(pieces[i].startsWith(k+'=')&&pieces[i].indexOf('=')===k.length,'unexpected key');
   data[k]=number(pieces[i].slice(k.length+1));
 }
 assert(data.frames>0&&data.min_us===25&&(!data.kinds||data.hz>0),'missing GPU clock or unexpected threshold');
 assert(!data.kinds?!data.stretches&&!data.total:data.stretches>=data.kinds);
 assert.equal(sum(tags.map(k=>data[k])),data.total,'category total');
 const seen=new Set(),used={draw:data.draw_tail,compute:data.compute_tail};
 for(const item of m[4]==='-'?[]:m[4].split(',')){
   const e=/^(pixel|vertex|mesh|geometry|hull|domain|amplification|compute)\.([a-f0-9]{16})\.(\d+)$/.exec(item);
   assert(e,'unknown stage or hash');
   const [,stage,hash,count]=e,key=stage+'.'+hash,ticks=number(count);
   assert(!seen.has(key),'duplicate GPU group');
   seen.add(key);
   assert(BigInt(ticks)*1000000n>=25n*BigInt(data.hz)*BigInt(data.frames),'entry below threshold');
   used[stage==='compute'?'compute':'draw']+=ticks;
   data.entries.push({key,stage,hash,ticks});
 }
 for(const k of Object.keys(used))assert.equal(used[k],data[k],k+' partition');
 return data;
}
export function blocks(text,window,{native=false}={}){
 const pending=[],rows=[],lo=Date.parse(window.startUtc),hi=Date.parse(window.endUtc);
 assert(Number.isFinite(lo)&&lo<hi,'invalid window');
 for(const line of text.split(/\r?\n/)){
   if(native)assert(!/layer: FSR upscale|Jjamppong FSR dispatch|FSR timing:|FSR: the title's upscaler context made/.test(line),
     'FSR activity on native route');
   if(/larp_gpu::jjam_sums:/.test(line)){
     const d=decode(line);
     // Inspect both queues, even in the partial reports excluded from averages.
     if(native)assert(d.fsr===0&&d.fsr_errors===0,'unexpected native FSR ticks or errors');
     assert.equal(d.queue,names[pending.length],'missing or reordered queue');
     pending.push(d);
   }else if(line.includes("larp_gpu::cardzones: the card's time by what ran (LARP_CARD_TIMES)")){
     const m=primary.exec(line);
     assert(m&&pending.length===2,'unpaired card report');
     const t=Date.parse(m[1]);
     assert(Number.isFinite(t)&&Date.parse(pending[0].at)<=Date.parse(pending[1].at)&&Date.parse(pending[1].at)<=t);
     const frames=number(m[2]);
     const inRange=t>lo&&t<hi;
     for(const [i,d] of pending.entries()){
       assert.equal(d.frames,frames,'frame count');
       assert.equal(d.kinds,number(m[4+2*i]),'kind count');
       const ms=d.hz?d.total*1000/d.hz/frames:0;
       assert(Math.abs(ms-Number(m[3+2*i]))<=0.005001,'card total mismatch');
       if(inRange&&rows.length)assert.equal(d.fsr_errors,0,'FSR error');
     }
     if(inRange){
       assert(!rows.length||Date.parse(rows.at(-1).end)<t,'reordered reports');
       rows.push({end:m[1],frames,graphics:pending[0],compute:pending[1]});
     }
     pending.length=0;
   }
   if(/FSR timing: timestamp pair unavailable|Jjamppong LMB relay v1/.test(line)){
     const t=Date.parse(line.split(' ',1)[0]);
     assert(t<lo||t>=hi,'missing FSR marks or long wait');
   }
 }
 assert(!pending.length,'orphan GPU report');
 assert(rows.length>=3,'insufficient complete samples');
 const preceding=rows.shift();
 if(native)for(const {graphics:g} of rows)
   assert(g.draw>0&&g.compute>0,'native timer missing graphics or compute work');
 return {precedingEnd:preceding.end,rows};
}
export function aggregate(rows,queue){
 const frames=sum(rows.map(r=>r.frames));
 const values={},groups=new Map();
 const all=['total',...tags,'draw_tail','compute_tail'];
 let active=0;
 for(const row of rows){
   const data=row[queue];
   if(data.kinds)active+=row.frames;
   const ms=ticks=>data.hz?ticks*1e3/data.hz:0;
   for(const k of all)values[k]=(values[k]??0)+ms(data[k]);
   for(const {key,stage,hash,ticks} of data.entries){
     let g=groups.get(key);
     if(!g){
       g={stage,hash,role:labels[hash]??null,ms:0,framesListed:0,reports:0};
       groups.set(key,g);
     }
     g.ms+=ms(ticks);
     g.framesListed+=row.frames;
     g.reports++;
   }
 }
 const perFrame=Object.fromEntries(all.map(k=>[k,active?round(values[k]/frames):null]));
 const entries=Array.from(groups.values(),({ms,...v})=>({...v,listedMsPerFrame:round(ms/frames)}))
    .sort((a,b)=>b.listedMsPerFrame-a.listedMsPerFrame);
 const family=new Map();
 for(const g of groups.values()){
   const k=g.role?.group??'unassigned';
   family.set(k,(family.get(k)??0)+g.ms);
 }
 return {framesWithKinds:active,framesWithoutKinds:frames-active,perFrame,
   listedFamilyMsPerFrame:Object.fromEntries([...family].map(([k,v])=>[k,round(v/frames)])),entries};
}
export function groups(text,window,{native=false}={}){
 const {rows,precedingEnd}=blocks(text,window,{native});
 const card=wholeReports(text,window);
 if(native)assert.equal(card.missingMarks.reportsAbovePrintedZero,0,'native GPU timing marks lost');
 assert.equal(card.precedingEnd,precedingEnd);
 assert.equal(card.firstReportUtc,rows[0].end);
 assert.equal(card.lastReportUtc,rows.at(-1).end);
 assert.equal(card.reports,rows.length);
 assert.equal(card.frames,sum(rows.map(r=>r.frames)));
 const queues={};
 for(const k of names){
   const out=aggregate(rows,k);
   const total=out.perFrame.total;
   assert.equal(card.queues[k].framesWithoutKinds,out.framesWithoutKinds);
   if(total!==null)assert(Math.abs(total-card.queues[k].reportedMsPerFrame)<=0.00501);
   const listed=sum(card.work.filter(x=>x.queue===k).map(x=>x.printedContributionMsPerFrame));
   queues[k]={...out,top40MsPerFrame:round(listed),top40SharePct:total?round(100*listed/total):null};
 }
 return {schema:1,scope:'Complete time reports by UTC end. GPU timestamp overhead is present. Queues and gaps may overlap. Entries and family sums are lower bounds over reported work. Tails include unmatched groups and reports below 25 us per frame. Draws are identified by final stage, not pixel cost alone.',
   queues,card};
}
export async function evidence(n){
 const m=await metrics(n);
 const {run,req}=location(m.id);
 const raw=read(join(run,'play.log.err'));
 assert.equal(m.logSHA256,sha(raw),'log changed');
 const native=byEngine(req.sha256)?.mode==='native-profile';
 assert.equal(Boolean(m.nativeProfile),native,'inconsistent native profile evidence');
 if(native){
   assert.equal(m.nativeProfile.engine,req.sha256);
   assert.equal(m.nativeProfile.requestSHA256,sha(read(join(run,'request.json'))),'request changed');
 }
 return {id:m.id,exe:req.sha256,logSHA256:m.logSHA256,reviewSHA256:m.reviewSHA256,
    ...(native?{nativeProfile:m.nativeProfile}:{}),
    labelSHA256:sha(read(fileURLToPath(new URL('lmb-pass-labels.json',import.meta.url)))),
    window:m.window,...groups(raw.toString(),m.window,{native})};
}
if(import.meta.main){
 const [op,n,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length&&/^[1-9]\d?$/.test(n));
 const result=await evidence(n);
 const mode=byEngine(result.exe)?.mode;
 assert(timedGroups(mode),'unrecognized profiling build');
 const file=join(base,'reports/vram/lmb-'+mode,'gpu-'+n+'.json');
 if(op==='write')fresh(file,JSON.stringify(result,null,2)+'\n');
 assert.deepEqual(result,JSON.parse(read(file)));
 const {queues:{graphics:g},card}=result;
 console.log({reports:card.reports,frames:card.frames,missing:card.missingMarks,
     perFrame:g.perFrame,top40SharePct:g.top40SharePct,families:g.listedFamilyMsPerFrame});
}
