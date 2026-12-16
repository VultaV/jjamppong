// Compare the visible compute pass population across the six timed runs.
// Only groups whose hash is present in every complete report enter the stable list.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {location} from './pilot-review.mjs';
import {read,base,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {groups} from './lmb-gpu-review.mjs';
const folder=join(base,'reports/vram/lmb-profile');
const round=x=>Number(x.toFixed(6));
const sum=xs=>xs.reduce((s,v)=>s+v,0);
function extract(n){
  const id='lmb-pad-'+n;
  const {run,req}=location(id);
  const dir=n===24?join(base,'reports/vram/lmb-exact'):folder;
  const gpu=JSON.parse(read(join(dir,'gpu-'+n+'.json')));
  const raw=read(join(run,'play.log.err')),text=raw.toString();
  assert.equal(sha(raw),gpu.logSHA256);
  assert.equal(gpu.id,id);assert.equal(req.sha256,gpu.exe);
  assert(req.fg===false&&req.rt==='hardware'&&req.mode==='quality'&&req.requiredExtent==='2560x1440'&&req.cap===60);
  assert.deepEqual(req.output,[3840,2160]);
  const {card,queues}=groups(text,gpu.window);
  assert.deepEqual(card,gpu.card);assert.deepEqual(queues,gpu.queues);
  assert.equal(queues.compute.perFrame.total,null);
  const logged=new Set();
  for(const m of text.matchAll(/^(\S+Z) .*shader replaced hash="([a-f0-9]{16})" stage="compute" /gm)){
    if(Date.parse(m[1])<=Date.parse(gpu.window.startUtc))logged.add(m[2]);
  }
  assert(logged.size>0);
  const {perFrame:g,entries}=queues.graphics;
  const compute=entries.filter(x=>x.stage==='compute');
  const total=rows=>round(sum(rows.map(x=>x.listedMsPerFrame)));
  const listed=total(compute);
  const fromReplacement=total(compute.filter(x=>logged.has(x.hash)));
  const otherListed=total(compute.filter(x=>!logged.has(x.hash)));
  assert(Math.abs(listed+g.compute_tail-g.compute)<(compute.length+2)*0.0000005);
  const top=k=>total(compute.slice(0,k));
  const stable=compute.filter(x=>x.reports===card.reports&&x.framesListed===card.frames);
  return {row:{id,log:gpu.logSHA256,frames:card.frames,reports:card.reports,computeMs:g.compute,listed,fromReplacement,
      otherListed,tail:g.compute_tail,groupCount:compute.length,top8:top(8),top20:top(20)},
     logged,stable:new Map(stable.map(x=>[x.hash,x]))};
}
export function priorities(){
 const runs=[21,22,23,24,25,26].map(extract);
 const common=[...runs[0].stable.keys()].filter(id=>runs.every(r=>r.stable.has(id)));
 const stable=common.map(hash=>{
    const ms=runs.map(r=>r.stable.get(hash).listedMsPerFrame);
    const sorted=ms.slice().sort((a,b)=>a-b);
    const loaded=runs.filter(r=>r.logged.has(hash)).length;
    return {hash,label:runs[0].stable.get(hash).role?.label??null,loaded,ms,
      median:round((sorted[2]+sorted[3])/2),min:sorted[0],max:sorted[5]};
 }).sort((a,b)=>b.median-a.median);
 return {scope:'All costs in ms per graphics queue frame. Compute only. Ordered by median of six run means for groups present in every complete report. loaded counts runs with a pre-window replacement record, not calls or coverage. Tail includes costs below print threshold. No speedup predicted.',
   rows:runs.map(r=>r.row),stable,
   coverage:runs.map((r,i)=>({id:r.row.id,common:round(sum(stable.map(x=>x.ms[i]))),
      commonWithoutLoad:round(sum(stable.filter(x=>x.loaded===0).map(x=>x.ms[i])))}))};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op));
 const p=priorities(),f=join(folder,'compute-21-26.json');
 if(op==='write')fresh(f,JSON.stringify(p,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(f)),p);
 console.log(p.stable.length,p.coverage);
 console.table(p.stable.filter(x=>!x.loaded).slice(0,8).map(({ms,...r})=>r));
}
