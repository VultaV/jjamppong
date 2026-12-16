import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inventory,profile,screen,scenario,portfolio} from './lmb-screen99.mjs';
const x='a'.repeat(16),y='b'.repeat(16);
const fixture=(n=100,reverse=false)=>({
 frames:n,compute:{total:0,kinds:0,stretches:0},graphics:{
 frames:n,hz:1000,fsr:0,draw:200,layer:50,other:50,total:800,compute:500,compute_tail:100,
 entries:[{stage:'compute',hash:x,ticks:reverse?300:100},{stage:'compute',hash:y,ticks:reverse?100:300},
 {stage:'pixel',hash:y,ticks:25}]}});
const fake=(id,flag=false)=>({id,logHash:'log'+id,...profile([fixture(100,flag)],[x])});
test('separate shader lists, residuals and other stages with exact frame weighting',()=>{
 const p=profile([fixture(100),fixture(150)],[x]);
 assert.equal(p.frames,250);
 assert.equal(p.msBy.compute,4);
 assert.equal(p.msBy.unlisted,0.8);
 assert.equal(p.msBy.listedOutside,2.4);
 assert.equal(p.msBy.listedReplacement,0.8);
});
test('multi-program estimates use the same runs and do not add separate minima',()=>{
 const report=screen([fake('A'),fake('B',true)],[1,2]);
 const p=scenario(report,[x,y],25);
 assert.deepEqual(p.costs.map(r=>r.scenarioMs),[1,1]);
 assert.deepEqual(p.costs[1].remaining,[0,1]);
 assert(!p.automaticApproval&&!report.autoAdopt);
 assert.equal(report.performanceVerdict,null);
});
test('partial coverage and changing classification cannot be forecast',()=>{
 const a=fake('A'),b=fake('B');
 b.groups[y].frames--;b.groups[x].key='listedOutside';
 const r=screen([a,b],[2]);
 assert.equal(r.ranked.length,0);
 assert.throws(()=>scenario(r,[x],100));
 assert.throws(()=>scenario(r,[y],100));
});
test('reject duplicate or nonsensical combinations',()=>{
 const r=screen([fake(1),fake(2)],[2]);
 for(const p of [0,101,NaN,Infinity,-1])assert.throws(()=>scenario(r,[x],p));
 for(const ids of [[],[x,x],['unknown']])assert.throws(()=>scenario(r,ids,10));
 assert.throws(()=>screen([fake(1),fake(1)],[2]));
 assert.throws(()=>screen([fake(1),{...fake(1),id:2}],[2]));
});
test('reject lost ticks, duplicate shader, other queue activity, or FSR route',()=>{
 for(const mutate of [a=>a.graphics.compute_tail++,a=>a.graphics.total++,a=>a.compute.total++,
  a=>a.graphics.entries[0].hash=y,a=>a.graphics.hz=0,a=>a.graphics.fsr++]){
  const a=fixture();
  mutate(a);assert.throws(()=>profile([a],[x]));
 }
});
test('only known replacement hashes from a single startup inventory',()=>{
 const stamp='2026-01-01T00:00:03Z';
 const line='2026-01-01T00:00:02Z INFO larp_gpu::shader_replace: shader replaced hash="'+x+'" stage="compute" file=sample';
 assert.deepEqual(inventory(line,stamp),[x]);
 for(const bad of ['',line+'\n'+line,line.replace('02Z','04Z'),line+'\nretrying with the translation'])
   assert.throws(()=>inventory(bad,stamp));
});

test('disjoint plan applies per-program rates by run and charges setup once',()=>{
 const report=screen([fake('A'),fake('B',true)],[1,2]);
 const changes=[{ids:[x],percent:50},{ids:[y],percent:10}];
 const plans=portfolio(report,[{name:'shared',overheadMs:0.25,changes},
    {name:'second',overheadMs:3,changes}]);
 assert.deepEqual(plans[0].rows.map(r=>r.remainingMs),[[0.45,1.45],[-0.35,0.65]]);
 assert.equal(plans[1].minNetMs,-2.2);
 assert(!plans[0].automaticApproval&&plans[0].performanceVerdict===null);
});
test('do not double-count an expensive shader, silently drop overhead or guess missing data',()=>{
 const report=screen([fake(1),fake(2)],[2]);
 const one={ids:[x],percent:20}, p={name:'a',overheadMs:0,changes:[one]};
 for(const bad of [[],[p,p],[{...p,overheadMs:-1}],[{...p,changes:[]}],[{...p,overhead:1}],
  [{...p,changes:[one,{ids:[y,x],percent:10}]}],[{...p,changes:[{ids:['missing'],percent:10}]}]])
   assert.throws(()=>portfolio(report,bad));
});
