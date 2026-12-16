// Reconstruct the failed trial from contiguous 10s counters, never synthesize a QA minute.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {metrics} from './lmb-anchor-metrics.mjs';
import {existsSync} from 'node:fs';
import {validatePool} from './lmb-pool-arm.mjs';
import {poolArm} from './lmb-pool-arm.mjs';
const root=join(base,'reports/vram/lmb-profile');
const json=p=>JSON.parse(read(p));
const round=x=>Number(x.toFixed(6));
const GiB=2**30;
const pick=(arr,p)=>arr[Math.max(0,Math.ceil(p*arr.length)-1)];
const memKeys=['dedicatedBytes','sharedBytes','residentBytes','privateBytes'];
export function usage(data,w){
 const lo=Date.parse(w.startUtc),hi=Date.parse(w.endUtc);
 assert(hi-lo>=30000&&hi-lo<61000);
 const rows=data.filter(row=>Date.parse(row.beginUtc)>=lo&&Date.parse(row.endUtc)<hi);
 assert(Math.abs(rows.length-(hi-lo)/1000)<2);
 const valid=v=>Number.isSafeInteger(v)&&v>=0;
 let last=lo;
 for(const [i,row] of rows.entries()){
   const {beginUtc,endUtc}=row;
   assert(Date.parse(beginUtc)>=last&&Date.parse(beginUtc)-last<1600);
   assert(Date.parse(endUtc)>=Date.parse(beginUtc)&&Date.parse(endUtc)-Date.parse(beginUtc)<500);
   assert(row.sample===rows[0].sample+i&&row.birthUtc===rows[0].birthUtc&&row.gpuInstance===rows[0].gpuInstance);
   last=Date.parse(endUtc);
   for(const key of memKeys)assert(valid(row[key])&&(row[key]!==0||key==='sharedBytes'),key);
 }
 assert(hi-last<1600);
 const columns={};
 for(const key of memKeys){
   const values=rows.map(row=>row[key]).sort((a,b)=>a-b),mid=values.length>>1;
   const medianBytes=values.length%2?values[mid]:(values[mid]+values[mid-1])/2;
   columns[key]={medianBytes,minGiB:round(values[0]/GiB),medianGiB:round(medianBytes/GiB),
     p95GiB:round(pick(values,.95)/GiB),maxGiB:round(values.at(-1)/GiB)};
 }
 return {samples:rows.length,firstSample:rows[0].sample,lastSample:rows.at(-1).sample,columns};
}
export function placements(log,w,active){
 const checkpoints=[],plans=[];
 const lo=Date.parse(w.startUtc),hi=Date.parse(w.endUtc);
 assert(!/alias pool: retrying|GPU page fault|DXGI_ERROR_DEVICE_(?:REMOVED|HUNG|RESET)|panicked at/.test(log));
 for(const line of log.split(/\r?\n/)){
  const at=line.split(' ')[0],t=Date.parse(at);
  if(line.includes('alias pool:')&&line.includes('laid out on the host:')){
    const found=/laid out on the host: (\d+) members of (\d+) with pages under them, (\d+) MB with memory of its own each, (\d+) MB in (\d+) heap\(s\) of placed resources \(the title's pages: (\d+) MB\).* own_formats=\[26\] whole_formats=\[\] minimum=0\.0 protected_bytes=(\d+)$/.exec(line);
    assert(found&&active&&t<lo,'unexpected shared heap placement');
    const [placed,total,independentMiB,allocatedMiB,heaps,titleMiB,protectedBytes]=found.slice(1).map(Number);
    assert(placed>0&&placed<=total&&allocatedMiB>0&&heaps>0&&titleMiB>0&&protectedBytes>0);
    plans.push({at,placed,total,independentMiB,allocatedMiB,heaps,titleMiB,protectedBytes});
  }
  if(t>=lo&&t<hi&&line.includes('Jjamppong memory checkpoint')){
    const match=/checkpoint cycle=(\d+) errors=0 textures=(\d+) copies=(\d+) alias=(\d+) /.exec(line);
    assert(match);
    const [cycle,textures,copies,alias]=match.slice(1).map(Number);
    assert.equal(alias>0,active);
    checkpoints.push({at,cycle,textures,copies,alias});
  }
 }
 assert(checkpoints.length>=1&&plans.length===Number(active));
 if(active){
   assert(!log.includes('exact pool plan'));
   assert(log.includes('tiled layout disabled (LARP_ALIAS_TILED=0)'));
   assert(checkpoints.every(x=>Math.floor(x.alias/2**20)===plans[0].allocatedMiB));
 }else assert(log.includes('exact pool plan mode=Probe'));
 return {plans,checkpoints};
}
export function sustained(log){
 const all=[...log.matchAll(/^(\S+Z) .*Jjamppong water interval v1 through=(\d+) elapsed_us=(\d+) frames=(\d+) max_us=(\d+) over100=(\d+) timed=true present_us=(\d+) gpu_wait_us=(\d+) pso_wait_us=(\d+) rt_valid=true .* site_drops=0 memory_valid=true budget_frame=\2 used=(\d+) budget=(\d+)$/gm)];
 const release=log.match(/^(\S+Z) .*QA released seq=2 frame=\d+ interrupted=false$/m);
 assert(release&&log.includes('action=Wake'));
 const after=all.filter(m=>Date.parse(m[1])>Date.parse(release[1]));
 const rows=after.map(([,at,t,u,n,max,over,p,g,ps,used,budget])=>({at,through:+t,us:+u,frames:+n,max:+max,over100:+over,presentUs:+p,gpuWaitUs:+g,psoUs:+ps,used:+used,budget:+budget}));
 const coverage=rows.slice(1);
 assert(coverage.length>=3);
 for(const [i,r] of coverage.entries()){
   assert(r.frames>0&&r.over100===r.frames&&r.through===rows[i].through+r.frames);
   assert(Math.abs((Date.parse(r.at)-Date.parse(rows[i].at))*1000-r.us)<20000);
 }
 const total=k=>coverage.reduce((a,x)=>a+x[k],0);
 return {startUtc:rows[0].at,endUtc:rows.at(-1).at,first:rows[0].through+1,last:rows.at(-1).through,
   frames:total('frames'),over100:total('over100'),intervalUs:total('us'),
   rate:round(total('frames')*1e6/total('us')),psoWaitUs:total('psoUs'),
   presentSharePct:round(total('presentUs')*100/total('us')),coverage};
}
export async function incident(){
 const a=await metrics('29'),b=location(poolArm);
 assert(validatePool(b.req));
 assert.deepEqual(a,json(join(root,'metrics-29.json')));
 const log=read(join(b.run,'play.log.err')).toString();
 const end=json(join(b.run,'exit.json'));
 assert(end.code===0&&end.signal===null&&existsSync(join(b.run,'frames/bench/stop')));
 assert(!existsSync(join(b.folder,'minute-pad-34.json'))&&!log.includes('camera minute v1 event="done"'));
 assert.match(log,/QA released seq=3 frame=\d+ interrupted=true/);
 const w=sustained(log);
 const source=read(join(root,'memory-34.ndjson'));
 const os=source.toString().trim().split(/\r?\n/).map(s=>JSON.parse(s));
 assert(os.every((r,i)=>r.schema===2&&r.package==='play-lmb-profile'&&r.sample===i&&r.birthUtc===os[0].birthUtc));
 assert(Date.parse(os[0].birthUtc)<Date.parse(w.startUtc)&&Date.parse(w.endUtc)<Date.parse(end.at));
 const old=read(join(root,'memory-29.ndjson'));
 assert.equal(sha(old),a.memorySHA256);
 const control=usage(old.toString().trim().split(/\r?\n/).map(s=>JSON.parse(s)),a.window);
 const trial=usage(os,w);
 const raw=read(join(location('lmb-pad-29').run,'play.log.err'));
 assert.equal(sha(raw),a.logSHA256);
 return {id:poolArm,exit:end,logSHA256:sha(log),memorySHA256:sha(source),interruptedStep:3,window:w,
  control,trial,controlLayout:placements(raw.toString(),a.window,false),layout:placements(log,w,true),
  scope:'Failed QA, no minute. Consecutive complete renderer intervals after wake vs a reference minute with no placement. Different windows and camera motion. No matched FPS, quality or score.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length);
 const report=await incident(),out=join(root,'pool-34-incident.json');
 if(op==='write')fresh(out,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(json(out),report);
 const {rate,frames,over100,intervalUs,psoWaitUs,presentSharePct}=report.window;
 console.log({rate,frames,over100,intervalUs,psoWaitUs,presentSharePct});
 for(const r of [report.control,report.trial])console.log(r.samples,memKeys.map(k=>r.columns[k].medianGiB));
}
