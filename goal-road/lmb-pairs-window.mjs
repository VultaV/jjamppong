// Compare a paired dispatch group with the other compute work in the same reports.
// This is a descriptive ratio, not an estimate of FPS or the active lane fraction.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {location} from './pilot-review.mjs';
import {read,fresh,base} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {blocks,aggregate} from './lmb-gpu-review.mjs';
const folder=join(base,'reports/vram/lmb-profile');
const round=x=>Number(x.toFixed(6));
export function paired(rows,ids){
 assert(rows.length>0&&new Set(ids).size===2&&ids.length===2);
 const points=rows.map(({graphics:g,frames})=>{
   const targets=g.entries.filter(e=>ids.includes(e.hash)&&e.stage==='compute');
   assert(targets.length===2&&targets[0].hash!==targets[1].hash);
   const pair=targets[0].ticks+targets[1].ticks;
   const rest=g.compute-pair;
   assert(pair>0&&rest>0&&g.hz>0&&frames>0);
   const scale=1000/(g.hz*frames);
   return {frames,ms:pair*scale,otherMs:rest*scale,ratio:pair/rest};
 });
 const sum=k=>points.reduce((a,b)=>a+b.frames*b[k],0);
 const frames=points.reduce((a,b)=>a+b.frames,0);
 const avg=sum('ms')/frames;
 const ordered=points.map(p=>p.ms).sort((a,b)=>a-b);
 const mid=Math.floor(ordered.length/2);
 return {frames,ms:round(avg),medianMs:round((ordered[mid]+ordered[(ordered.length-1)>>1])/2),
    minMs:round(ordered[0]),maxMs:round(ordered.at(-1)),otherMs:round(sum('otherMs')/frames),
    relativePct:round(100*sum('ms')/sum('otherMs')),series:points.map(p=>round(p.ms))};
}
export function compare(){
 const groups=['quad-25','hit-26'].map(stem=>{
   const {controls,trial}=JSON.parse(read(join(folder,stem+'.json')));
   assert.deepEqual(controls.map(t=>t.id),[21,22,23].map(n=>'lmb-pad-'+n));
   const ids=trial.programs.map(p=>p.id);
   const samples=[...controls,trial].map(t=>{
     const {run}=location(t.id);
     const raw=read(join(run,'play.log.err'));
     assert.equal(sha(raw),t.logSHA256);
     const {rows}=blocks(raw.toString(),t.window);
     assert.equal(rows.length,t.gpuReports.reports);
     const p=paired(rows,ids);
     assert.equal(p.frames,t.gpuReports.frames);
     assert(Math.abs(p.ms-t.pairListedMsPerFrame)<.0000011);
     const g=aggregate(rows,'graphics').perFrame;
     assert.equal(g.total,t.graphicsMsPerFrame);
     return {id:t.id,...p,graphics:g.total,compute:g.compute};
   });
   return {stem,ids,samples};
 });
 return {scope:'Per-block min, median and max and frame-weighted means in ms per frame. relativePct = 100 times pair cost divided by other compute on the same queue. Reference conditions may vary. Blocks within one trial are not independent runs.',groups};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op));
 const result=compare(),file=join(folder,'windows-25-26.json');
 if(op==='write')fresh(file,JSON.stringify(result,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(file)),result);
 for(const group of result.groups)console.table(group.samples.map(({series,...s})=>s));
}
