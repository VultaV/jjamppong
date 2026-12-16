// Supplemental diagnostics. All 6 complete pre-input capture pairs, selected
// by command number alone. No alignment, image selection or acceptance override.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {decodeScene,comparison} from './lmb-scatter-scene.mjs';

const names=[null,'player','wake','pan-right','pan-left','tilt-up','tilt-down','camera-minute'];
const dir=join(base,'reports/vram/lmb-material');
export function plan(n){
 assert([29,31,32,37,38].includes(n));
 const id='lmb-pad-'+n,{frames,folder,arm,req,run}=location(id);
 assert.equal(JSON.parse(read(join(run,'exit.json'))).code,0);
 const actions=read(join(folder,'check-'+arm+'.jsonl')).toString().trim().split(/\r?\n/).map(JSON.parse);
 assert.deepEqual(actions.at(-1),{complete:true,steps:names.slice(1,7)});
 const minutes=JSON.parse(read(join(folder,'minute-'+arm+'.json')));
 assert.equal(minutes.id,id);assert.match(minutes.release,/^released seq=7 frame=\d+ interrupted=false$/);
 const phases=[];
 let last=0;
 for(let i=1;i<=7;i++){
   const action=names[i];
   const cmd=read(join(frames,'bench','step-'+String(i).padStart(3,'0')+'.txt')).toString();
   const frame=Number(cmd.split(' ')[0]);
   assert(Number.isSafeInteger(frame)&&frame>last);
   assert.equal(cmd,frame+' '+action+'\n');
   if(i<7){
     const steps=actions.filter(s=>s.seq===i);assert.equal(steps.length,1);
     const [s]=steps;
     assert(s.before[1]===frame&&s.action===action&&s.status==='released'&&s.changed===true&&s.after>frame);
     if(i>=3)assert(actions.some(m=>m.good===true&&m.op===action));
     last=s.after;
   }else assert.equal(minutes.frame,frame);
   if(i>1)phases.push({seq:i,action,frame});
 }
 return {id,frames,seed:req.fullDigest,phases,lastDigest:minutes.digest};
}
async function plane(p,i){
 const info=p.phases[i];
 const raw=read(join(p.frames,'frame-'+info.frame+'.png')),digest=sha(raw);
 if(info.seq===7)assert.equal(digest,p.lastDigest);
 return decodeScene(p.id,{...info,digest},raw);
}
export async function audit(){
 const [a,...others]=[29,31,32,37,38].map(plan);
 assert(others.every(p=>a.seed===p.seed));
 const records=[];
 for(let i=0;i<a.phases.length;i++){
   const control=await plane(a,i);
   for(const p of others){
     const other=await plane(p,i);
     assert.equal(control.shot.action,other.shot.action);
     const result=comparison(control,other);
     if(i===5&&[37,38].some(n=>p.id==='lmb-pad-'+n)){
       const file=p.id.endsWith('37')?'mask-29-37':'material-29-38';
       assert.deepEqual(result,JSON.parse(read(join(base,'reports/vram/lmb-profile',file+'.json'))).scene);
     }
     records.push({ref:control.shot,trial:other.shot,...result});
   }
 }
 return {seed:a.seed,records,scope:'All steps 2–7 against trial 29. Same six inputs at varying world times. No acceptance overrides, pixel shifting, or best-frame filtering. Single-frame diagnostics cannot certify quality.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const data=await audit(),path=join(dir,'camera.json');
 if(op==='write')fresh(path,JSON.stringify(data,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(path)),data);
 for(const row of data.records)console.log(row.to.slice(-2),row.ref.action,row.status,row.summary.matched,row.summary.displaced,row.summary.medianZeroSimilarity);
}
