// Compare fixed endpoints of the existing two-axis QA sweep.
// Intentionally independent of any menu, external controls or live render hooks.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {location,replay} from './pilot-review.mjs';
import {reviewMinute} from './pilot-minute-review.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {decodeScene,comparison} from './lmb-scatter-scene.mjs';

const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
export function endpoints({id,exe,save,logHash,window},evidence,receipt){
 assert.equal(id,receipt.id);
 assert.equal(id,evidence.id);
 assert.equal(exe,evidence.engine);
 assert.equal(save,evidence.fullDigest);
 assert.equal(logHash,evidence.logPrefixSHA256);
 const rows=evidence.proof;
 assert.deepEqual(rows.map(r=>r.op),['player','wake','pan-right','pan-left','tilt-up','tilt-down']);
 let last=0;
 for(const [i,row] of rows.entries()){
   assert.equal(row.seq,i+1);
   assert(row.frames.length===3&&row.digests.length===3&&row.digests.every(hash));
   for(const f of row.frames){assert(Number.isSafeInteger(f)&&f>last);last=f}
 }
 assert(hash(receipt.digest)&&Number.isSafeInteger(receipt.frame)&&last<receipt.frame);
 assert(Number.isSafeInteger(window.first)&&receipt.frame<window.first);
 const mark=(i,k)=>({frame:rows[i].frames[k],digest:rows[i].digests[k]});
 const end={frame:receipt.frame,digest:receipt.digest};
 return [
   {name:'pan',a:mark(2,1),b:mark(3,2)},
   {name:'tilt',a:mark(4,1),b:mark(5,2)},
   {name:'settle',a:mark(5,2),b:end},
   {name:'whole',a:mark(2,1),b:end}
 ];
}

export async function assess(pairs,load){
 const observations=[];
 for(const {name,a,b} of pairs){
   const x=await load(a), y=await load(b);
   assert.deepEqual(x.shot,a);assert.deepEqual(y.shot,b);
   const {status,geometryCandidate,lightCandidate,failures,summary,checks}=comparison(x,y);
   observations.push({name,a,b,status,geometryCandidate,lightCandidate,failures,summary,
     unmatched:checks.filter(c=>!c.matched).map(c=>[c.row,c.column])});
 }
 return {observations,matchedScene:false,cameraPath:'unobserved'};
}

export async function audit(id){
 const minute=await reviewMinute(id);
 const {run,arm,frames,folder}=location(id);
 const evidence=await replay(id);
 const receipt=JSON.parse(read(join(folder,'minute-'+arm+'.json')));
 const pairs=endpoints(minute,evidence,receipt);
 const result=await assess(pairs,shot=>decodeScene(id+'@'+shot.frame,shot,
   read(join(frames,'frame-'+shot.frame+'.png'))));
 assert.equal(minute.logHash,sha(read(join(run,'play.log.err'))));
 return {id,exe:minute.exe,save:minute.save,logHash:minute.logHash,first:minute.window.first,
   traceHash:minute.window.traceHash,...result};
}

if(import.meta.main){
 const [op,...nums]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&nums.length&&new Set(nums).size===nums.length);
 assert(nums.every(n=>/^[1-9][0-9]{0,2}$/.test(n)));
 for(const n of nums){
   const result=await audit('lmb-pad-'+n);
   const file=join(base,'reports/vram/bogdy','return-'+n+'.json');
   const data=JSON.stringify(result,null,2)+'\n';
   if(op==='write')fresh(file,data);
   assert.equal(read(file).toString(),data);
   console.log(n,...result.observations.map(r=>[r.name,r.a.frame,r.b.frame,
     r.summary.matched,r.summary.displaced,r.status,...r.failures].join('/')));
 }
}

