import test from 'node:test';
import assert from 'node:assert/strict';
import {prefix,exclusive} from './pilot-state.mjs';
import {location,checkpoint} from './pilot-review.mjs';
import {read} from './vram-package.mjs';
const journal=read(location('lmb-pad-9').file).toString().trimEnd().split('\n').map(s=>JSON.parse(s));
test('only released and verified boundaries can resume a real session',async()=>{
 const ok=[1,2,3,5,7,9];
 for(let i=0;i<=journal.length;i++){
   const d=journal.slice(0,i);
   if(ok.includes(i)){
     const saved=prefix(d,true);
     assert.deepEqual(saved.steps,d.filter(r=>r.action).map(r=>r.action));
     assert.equal(saved.unstable,i>=2?1:0);
   }else assert.throws(()=>prefix(d,true));
 }
 assert.throws(()=>prefix(journal.slice(0,7),false));
 await assert.rejects(checkpoint('lmb-pad-9',true));
});
test('no recovery from a failed, duplicated or partial result',()=>{
 for(const [i,change] of [[0,{seq:2}],[0,{playerAfter:true}],[1,{sent:true}],[2,{action:'nudge'}],
    [3,{after:0}],[3,{status:'unknown'}],[4,{direction:'right'}],[4,{idle:'down'}],[4,{good:false}]]){
   const data=structuredClone(journal.slice(0,5));Object.assign(data[i],change);
   assert.throws(()=>prefix(data,true));
 }
});
test('a second controller cannot enter a running trial and a thrown check releases the guard',async()=>{
 const enter=fn=>exclusive('lmb-pad-99',fn);
 await enter(async()=>await assert.rejects(enter(()=>assert.fail('duplicate')),{code:'EADDRINUSE'}));
 await assert.rejects(enter(()=>{throw Error('interrupted')}),/interrupted/);
 assert.equal(await enter(()=>7),7);
});
