import test from 'node:test';
import assert from 'node:assert/strict';
import {rowsFor,compare} from './lmb-native-cost.mjs';

test('use complete reports and weigh by frames, never zero-fill missing shaders',()=>{
 const row=(frames,ms,passes,phase='turn')=>({phase,frames,ms:{compute:ms,draw:1,layer:1,fsr:0,other:0,total:ms+2},passes});
 const q=[row(1,10,{a:2,b:1}),row(3,20,{a:3,b:2})],n=[row(2,30,{a:4,c:1}),row(2,40,{a:6,b:1})];
 const result=compare(q,n);
 assert.equal(result.categories.compute.quality,17.5);
 assert.equal(result.categories.total.delta,17.5);
 assert.equal(result.categories.fsr.ratio,null);
 assert.equal(result.passes.length,1);
 assert.equal(result.passes[0].key,'a');
 assert.equal(result.measuredDeltaMs,2.25);
 assert.equal(result.outsideMatchedMs,15.25);
 assert.equal(result.unmatched,2);
 assert.deepEqual(result.phases.map(p=>p.phase),['turn']);
 q[0].ms.total++;
 assert.throws(()=>compare(q,n),/GPU partition/);
});
test('classify only closed intervals fully inside one camera phase',()=>{
 const iso=n=>new Date(n).toISOString();
 const events=['begin','right','right_end','left','left_end','done'].map((name,i)=>({name,utc:[0,2000,2200,3000,3200,5000][i]}));
 const row=ms=>({frames:20,end:iso(ms),graphics:{kinds:2,hz:1000,frames:20,compute:100,draw:0,fsr:0,layer:0,other:0,total:100,entries:[{key:'a',ticks:100}]}});
 const data=rowsFor({precedingEnd:iso(0),rows:[1000,2100,2300,2500,4000,4500].map(row)},events);
 assert.deepEqual(data.map(r=>r.phase),['start','mixed','mixed','turn','mixed','end']);
 assert.equal(data[1].passes.a,5);
 assert.throws(()=>rowsFor({precedingEnd:iso(2000),rows:[row(1000)]},events));
});
