// Compare the fixed pre-window originals and screen every post-wake capture
// using the output step implied by the verified internal render route.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {inspectWater} from './water-grid.mjs';
import {load,comparison} from './lmb-scatter-scene.mjs';
async function scan(n){
 const id='lmb-pad-'+n,{req,frames,file}=location(id);
 const dir=join(base,'reports/vram/lmb-'+(n===32?'native-profile':'profile'));
 const rev=JSON.parse(read(join(dir,'review-'+n+'.json')));
 assert.equal(rev.id,id);
 assert.equal(rev.exe,req.sha256);
 assert.equal(req.requiredExtent,n===32?'3840x2160':'2560x1440');
 assert(rev.matchedMrt>0&&rev.presentSamples>0&&req.fg===false);
 assert(n===32?rev.native&&rev.dispatches===0:rev.dispatches>=2);
 const lines=read(file).toString().trim().split(/\r?\n/).map(s=>JSON.parse(s));
 const rows=lines.filter(r=>r.action);
 assert.deepEqual(rows.map(r=>r.action),['player','wake','pan-right','pan-left','tilt-up','tilt-down']);
 const entry=await load(n);
 const numbers=rows.slice(1).map(r=>r.after).concat(entry.shot.frame);
 assert(numbers.every((x,i)=>Number.isSafeInteger(x)&&x>0&&x<rev.window.first&&(!i||x>numbers[i-1])));
 const samples=[];
 for(const frame of numbers){
   const data=await inspectWater(join(frames,'frame-'+frame+'.png'),n===32?'native':'quality');
   if(frame===entry.shot.frame)assert.equal(data.sha256,entry.shot.digest);
   samples.push(data);
 }
 return {entry,results:{id,step:n===32?16:24,extent:req.requiredExtent,samples}};
}
export async function analyze(){
 const runs=[];
 for(const n of [29,31,32])runs.push(await scan(n));
 return {scope:'Geometry screening only. Pre-minute QA captures, fixed phase from screen origin. No determination of water presence, shader causation or image-quality parity. Timing results exclude these captures.',
   scans:runs.map(r=>r.results),comparisons:runs.slice(1).map(r=>comparison(runs[0].entry,r.entry))};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!extra.length);
 const report=await analyze(),file=join(base,'reports/vram/lmb-water-31/frames.json');
 if(op==='write')fresh(file,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(file)),report);
 for(const s of report.scans)console.log(s.id,s.step,s.samples.map(v=>v.count));
 for(const c of report.comparisons)console.log(c.from,c.to,c.status,c.failures);
}

