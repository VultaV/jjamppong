// Compare the first 20 seconds after queued pipelines finish. The test
// controller will not wake the parked avatar during this window.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {measure} from './pilot-pair.mjs';
import {cardTimes} from './card-times.mjs';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
const stamp=s=>s.split(' ')[0];
const at=s=>Date.parse(stamp(s));
function fields(s,keys){
 const words=Object.fromEntries([...s.matchAll(/ ([a-z_]+)=(\d+(?:\.\d+)?)(?=\s|$)/g)].map(m=>[m[1],+m[2]]));
 return Object.fromEntries(keys.split(' ').map(k=>{assert(Number.isFinite(words[k]),k);return [k,words[k]]}));
}
export function entry(log){
 const lines=log.split(/\r?\n/);
 const one=tag=>{const matches=lines.filter(s=>s.includes(tag));assert.equal(matches.length,1,tag);return matches[0]};
 const start=one('Jjamppong QA started seq=1 '),gate=one("pipelines: the title's render phases are built,"),wake=one('Jjamppong QA started seq=2 ');
 const t=at(gate);
 assert(at(start)<t&&t+20000<=at(wake)&&start.endsWith(' action=Player')&&wake.endsWith(' action=Wake'));
 const rows=lines.filter(s=>at(s)>=t&&at(s)<t+20000);
 const hitches=rows.filter(s=>s.includes('larp_gpu::host: hitch: frame interval exceeded threshold ')).map(s=>({
   at:stamp(s),afterGateMs:at(s)-t,...fields(s,'dt_ms thin_wait_ms gpu_wait_ms pso_wait_ms draws')
 })).sort((a,b)=>b.dt_ms-a.dt_ms);
 const submissions=rows.filter(s=>s.includes('deferred lists: submission time on the calling thread ')).map(s=>({
   at:stamp(s),...fields(s,'total_us inline_us sleep_us lists')
 })).sort((a,b)=>b.total_us-a.total_us);
 const chunks=[];
 for(const s of rows.filter(s=>s.includes('deferred lists: last recording during submission '))){
   const timeline=s.split(' timeline=')[1];assert(timeline);
   for(const part of timeline.split(';').filter(Boolean)){
     const m=/^(-?\d+),(\d+),(\d+),([01]),(\d+),([01]),(\d+)$/.exec(part);
     assert(m,'invalid chunk');
     chunks.push({at:stamp(s),durationMs:+m[2]/1e6,calls:+m[3],closing:m[4]==='1',worker:m[6]==='1',tid:+m[5]});
   }
 }
 const drops=rows.flatMap(s=>{
   const m=/dropped per frame: (\d+) without a host pipeline \(\d+ being made\), (\d+) indirect executions/.exec(s);
   return m?[{at:stamp(s),pipeline:+m[1],indirect:+m[2]}]:[];
 });
 return {gateUtc:stamp(gate),fromPlayerMs:t-at(start),toWakeMs:at(wake)-t,windowMs:20000,
   ...fields(gate,'ms skipped_with_blob kept_preloaded'),over100:hitches.filter(x=>x.dt_ms>100).length,
   hitches,drops,largestSubmissions:submissions.slice(0,5),longestChunks:chunks.sort((a,b)=>b.durationMs-a.durationMs).slice(0,5)};
}
// A reported span ends at its timestamp. Discard the first partial report.
export function wholeReports(text,range){
 const times=text.split(/\r?\n/).filter(s=>s.includes("larp_gpu::cardzones: the card's time by what ran (LARP_CARD_TIMES)"))
  .map(stamp).filter(s=>Date.parse(s)>Date.parse(range.startUtc)&&Date.parse(s)<Date.parse(range.endUtc));
 assert(times.length>=3,'insufficient GPU samples');
 const out=cardTimes(text,{fromUtc:times[1],toUtc:range.endUtc});
 assert(out.status==='ok'&&out.reports===times.length-1&&out.queues.graphics.framesWithoutKinds===0);
 return {precedingEnd:times[0],...out};
}
export function submission(text,range){
 const mode='report';
 const rows=text.split(/\r?\n/).filter(s=>s.includes('larp_gpu::host::sendprep: '));
 const setup=rows.shift();
 assert(setup&&setup.includes('mode="'+mode+'" parts=2 ')&&setup.includes('groups planned and timed, behaviour unchanged'));
 const timed=rows.map(s=>{
   assert(s.includes('send as prepared (LARP_SEND_AS_PREPARED='+mode+') last ')&&
     s.includes('(upper bound: planned groups'));
   const record=fields(s.replaceAll(';',''),'frames calls split_calls ms_gained_per_frame plan_check_ms_per_frame unmatched order_violations sent_with_unsent_dependency');
   assert(record.frames>0&&record.unmatched===0&&record.order_violations===0&&record.sent_with_unsent_dependency===0,'unsafe split');
   return {utc:stamp(s),...record};
 });
 const t=timed.filter(x=>Date.parse(x.utc)>Date.parse(range.startUtc)&&Date.parse(x.utc)<Date.parse(range.endUtc));
 assert(t.length>=3);
 const prior=t.shift();
 const sum=k=>t.reduce((a,x)=>a+x[k],0);
 const mean=k=>Number((t.reduce((a,x)=>a+x[k]*x.frames,0)/sum('frames')).toFixed(4));
 return {mode,precedingEnd:prior.utc,reports:t,frames:sum('frames'),splits:sum('split_calls'),allChecked:timed.length,
   leadMsPerFrame:mean('ms_gained_per_frame'),planningMsPerFrame:mean('plan_check_ms_per_frame'),
   interpretation:'Hypothetical upper bound on advancing sends, not time saved'};
}
export async function sample(n){
 assert(/^[1-9]\d?$/.test(n));
 const file=join(base,'reports/vram/lmb-qs/memory-'+n+'.ndjson');
 const {req,results}=await measure('lmb-pad-'+n,file);
 const buf=read(join(results.run,'play.log.err')).subarray(0,results.logPrefixBytes);
 assert.equal(sha(buf),results.logPrefixHash);
 const text=buf.toString(),startup=entry(text),card=req.tracePreset==='card-lists';
 assert.equal(card,text.includes("larp_gpu::cardzones: the card's time by what ran (LARP_CARD_TIMES)"));
 const ram=read(file).toString().trim().split('\n').map(s=>JSON.parse(s)).filter(r=>{
   const dt=Date.parse(r.beginUtc)-Date.parse(startup.gateUtc);return dt>=0&&dt<20000;
 });
 const values=k=>ram.map(r=>r[k]).filter(Number.isFinite);
 const low=values('systemCommitRemainingBytes'),high=values('privateBytes');
 Object.assign(startup,{memorySamples:ram.length,minCommitFree:low.length?Math.min(...low):null,maxPrivate:high.length?Math.max(...high):null});
 const plan=req.tracePreset==='submission-plan';
 return {schema:1,results,startup,...(card?{card:wholeReports(text,results.still)}:{}),
   ...(plan?{submission:submission(text,results.still)}:{}),
   notes:['Host warnings and rounded drop reports by end timestamp. No exact count of dropped draws.',
   'CPU wait counters overlap. Chunks represent only the last recording to finish per reported batch.',
   'Camera-aware benchmark. Profiling results must stay separate from uninstrumented controls.']};
}
if(import.meta.main)console.log(JSON.stringify(await sample(process.argv[2]),null,2));
