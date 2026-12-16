// Only closed runs with a matching on-disk profile qualify.
// Count each insertion into a native submission vector, including list re-use.
// A link is a candidate. Counters are recorded on the CPU, not GPU timings.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {validateC56,c56Arm,c56Engine,c56Source} from './pilot-quality.mjs';
import {location} from './pilot-review.mjs';
import {metrics} from './lmb-anchor-metrics.mjs';
import {evidence} from './lmb-gpu-review.mjs';
import {stage} from './water-stage.mjs';
import {review as c56Probe} from './lmb-c56-review.mjs';
const dir=join(base,'reports/vram/lmb-c56obs');
const round=x=>+x.toFixed(6);
const json=f=>JSON.parse(read(f));
const keys=['calls','attempts','scratch','compute','outside','first','broken','eligible','submitted','heads','links','other'];
const marker='Jjamppong C56 recorded v1';
const fields=new RegExp('^(\\S+Z) +INFO larp_gpu::list::c56obs: '+marker+' through=(\\d+) reset=(true|false) '+keys.map(k=>k+'=(\\d+)').join(' ')+'$');
function sum(rows) {
  const totals=Object.fromEntries(['frames',...keys].map(k=>[k,rows.reduce((n,r)=>n+r[k],0)]));
  const {frames,submitted,heads,links,other,outside,first,broken,eligible}=totals;
  assert(frames>0&&submitted>0&&totals.calls>0);
  return {intervals:rows.length,firstFrame:rows[0].from,lastFrame:rows.at(-1).through,
    totals,recordedDirect:outside+first+broken+eligible,submittedDirect:heads+links+other,
    pairsPerFrame:round(links/frames),maxPairsPerFrame:round((links+other)/frames)};
}
export function parse(log,w) {
 const events=[],intervals=new Map();
 for(const line of log.split(/\r?\n/)){
   if(line.includes(marker)){
     const m=fields.exec(line);
     assert(m,'malformed C56 entry');
     const [,utc,through,reset,...values]=m;
     assert.equal(reset,events.length?'false':'true');
     assert(Number.isFinite(Date.parse(utc)));
     assert([through,...values].every(x=>Number.isSafeInteger(Number(x))));
     events.push({utc,through:+through,...Object.fromEntries(keys.map((k,i)=>[k,+values[i]]))});
   }else if(line.includes('Jjamppong water interval v1')){
     const m=/^(\S+Z) .*Jjamppong water interval v1 through=(\d+) elapsed_us=(\d+) frames=(\d+) /.exec(line);
     assert(m&&!intervals.has(+m[2]));
     intervals.set(+m[2],{utc:m[1],us:+m[3],frames:+m[4]});
   }
 }
 assert.equal(events.length,intervals.size+1);
 const rows=events.slice(1).map((r,i)=>{
   const p=events[i],row=intervals.get(r.through);
   assert(row&&row.frames>0&&row.frames===r.through-p.through);
   assert(Math.abs(Date.parse(r.utc)-Date.parse(row.utc))<100);
   assert(Math.abs(Date.parse(r.utc)-Date.parse(p.utc)-row.us/1000)<100);
   return {...r,from:p.through+1,frames:row.frames};
 });
 const whole=rows.filter(r=>r.from>=w.first&&r.through<=w.last);
 const overlap=rows.filter(r=>r.from<=w.last&&r.through>=w.first);
 assert(whole.length>=4&&overlap[0].from<=w.first&&overlap.at(-1).through>=w.last);
 assert.equal(w.last-w.first+1,w.frames);
 return {whole:sum(whole),overlap:sum(overlap),all:sum(rows),rows};
}

export async function report(){
 const {run,req,folder}=location(c56Arm);
 assert(validateC56(req)&&req.sha256===c56Engine);
 assert.equal(stage(false,'c56obs').output,c56Source);
 for(const prefix of ['warm','seed']){
   const get=n=>json(join(folder,prefix+'-pad-'+n+'.json'));
   if(prefix==='seed')assert.deepEqual(get(29),get(36));
   else assert.deepEqual({...get(29),mode:c56Arm},get(36));
 }
 const g=await evidence('36'),m=await metrics('36');
 assert.deepEqual(g,json(join(dir,'gpu-36.json')));
 assert.deepEqual(m,json(join(dir,'metrics-36.json')));
 const log=read(join(run,'play.log.err')).toString();
 assert.equal(sha(log),g.logSHA256);
 const w=json(join(dir,'review-36.json')).window;
 const observed=parse(log,m.window);
 const synthetic=c56Probe();
 const {frames,fps,low1Fps,p99ms}=w;
 const {whole,overlap}=observed;
 const upper=overlap.totals.links+overlap.totals.other;
 const usPerPair=synthetic.direct.pairedSavedMedianUs/(1536-896);
 return {id:c56Arm,engine:c56Engine,source:c56Source,logSHA256:g.logSHA256,
   window:{frames,fps,low1Fps,p99ms},observed,
   scale:{syntheticDirectUsPerPair:usPerPair,wholeCandidateEstimateUsPerFrame:round(whole.pairsPerFrame*usPerPair),
     allPossiblePairsFromOverlappingIntervals:upper,goalMsShortfall:round(1000/fps-1000/60)},
   scope:'Observer only. Candidate pairs in the same translated command stream. Exact CPU counter windows. No GPU cost or attribution to individual rendered frames. The synthetic ratio is illustrative only.'};
}
if(import.meta.main){
 const [op,...args]=process.argv.slice(2);
 assert(!args.length&&['write','verify'].includes(op));
 const out=join(dir,'result.json'),r=await report();
 if(op==='write')fresh(out,JSON.stringify(r,null,2)+'\n');
 assert.deepEqual(json(out),r);
 console.log(r.window,r.observed.whole,r.scale);
}
