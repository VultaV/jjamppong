// Residuals are per-zone *search results*. Do not transform an image, choose a
// better frame or pass a rejected comparison on the strength of a displacement.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {location} from './pilot-review.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {audit as validateReturn} from './bogdy-return.mjs';
import {decodeScene,comparison} from './lmb-scatter-scene.mjs';
import quality from './scale-detail.cjs';
const folder=join(base,'reports/vram/bogdy');
const radius=quality.policies.searchRadiusPx;

export function offsetCounts(checks){
 assert.equal(checks.length,12);
 const bins={},zones=new Set();
 let boundary=0,invalid=0;
 for(const {row,column,geometry} of checks){
   const {dx,dy,similarity}=geometry.best;
   assert([row,column,dx,dy].every(Number.isInteger));
   assert(0<=row&&row<3&&0<=column&&column<4);
   zones.add(4*row+column);
   const distance=Math.max(Math.abs(dx),Math.abs(dy));
   assert(distance<=radius);
   if(similarity===null){invalid++;continue}
   assert(Number.isFinite(similarity));
   const key=dx+','+dy;
   bins[key]=(bins[key]??0)+1;
   if(distance===radius)boundary++;
 }
 assert.equal(zones.size,12);
 return {bins,boundary,invalid};
}

function inspect(a,b){
 const {from,to,status,failures,summary,checks}=comparison(a,b);
 return {from,to,frames:[a.shot.frame,b.shot.frame],status,failures,summary,
   ...offsetCounts(checks),matchedScene:false};
}
async function record(n){
 const report=read(join(folder,'return-'+n+'.json'));
 const r=JSON.parse(report);
 assert.deepEqual(r,await validateReturn('lmb-pad-'+n));
 const {frames}=location(r.id);
 const load=s=>decodeScene(r.id,s,read(join(frames,'frame-'+s.frame+'.png')));
 const first=await load(r.observations[0].a);
 const pan=await load(r.observations[0].b);
 const last=await load(r.observations[3].b);
 const turn=inspect(first,pan),whole=inspect(first,last);
 assert.deepEqual(turn.summary,r.observations[0].summary);
 assert.deepEqual(whole.summary,r.observations[3].summary);
 return {first,last,result:{id:r.id,save:r.save,source:sha(report),turn,whole}};
}
export async function compareSet(ns){
 assert(ns.length>=2&&ns.length<=6&&ns.every((n,i)=>/^[1-9][0-9]?$/.test(n)&&(!i||+n>+ns[i-1])));
 const trials=[],within=[],between=[];
 for(const n of ns){
   const t=await record(n);
   for(const prev of trials){
     assert.equal(prev.result.save,t.result.save,'different seed');
     between.push({beforePan:inspect(prev.first,t.first),beforeMinute:inspect(prev.last,t.last)});
   }
   trials.push(t);within.push(t.result);
 }
 return {scope:'Independent fixed zones, integer dx,dy from A to B in output pixels. A maximum at the search limit is censored. No frame selection, image registration or pose inference.',
   radius,within,between,matchedScene:false};
}
if(import.meta.main){
 const [op,...ns]=process.argv.slice(2);
 assert(['write','verify'].includes(op));
 const result=await compareSet(ns);
 const file=join(folder,'drift-'+ns.join('-')+'.json');
 const data=JSON.stringify(result,null,2)+'\n';
 if(op==='write')fresh(file,data);
 assert.equal(read(file).toString(),data);
 for(const w of result.within)console.log(w.id,JSON.stringify(w.turn.bins),w.turn.boundary);
 for(const {beforePan:a,beforeMinute:b} of result.between)
   console.log(a.from,a.to,...[a,b].map(q=>[q.summary.matched,q.summary.displaced,q.status].join('/')));
}

