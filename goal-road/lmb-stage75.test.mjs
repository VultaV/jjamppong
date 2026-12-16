import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeStages} from './lmb-stage75.mjs';

// Synthetic costs in microseconds per frame. Pixel and compute deliberately
// share a hash. Only their fully qualified keys identify them.
const pixel='pixel.'+'a'.repeat(16);
const compute='compute.'+'a'.repeat(16);
const fast='compute.'+'b'.repeat(16);
const slow='pixel.'+'c'.repeat(16);
const sparse='compute.'+'d'.repeat(16);
const once='pixel.'+'e'.repeat(16);

function row(frames,mhz,p,c,f,s,optional,edge){
  const ticks=us=>us*frames*mhz;
  const costs=[[pixel,p],[fast,f],[slow,s],[compute,c],[sparse,optional],[once,edge]];
  const entries=costs.filter(([,us])=>us!==null).map(([key,us])=>({key,ticks:ticks(us)}));
  return {frames,graphics:{
    hz:mhz*1000000,draw:ticks(p+s+(edge??0)+10),compute:ticks(c+f+(optional??0)+15),
    draw_tail:ticks(10),compute_tail:ticks(15),entries
  }};
}

function runs(){
  const exe='f'.repeat(64);
  return [
    {id:'A',exe,logHash:'1'.repeat(64),rows:[
      row(100,1,1000,2500,1000,4000,500,25),
      row(300,2,3000,1500,2000,2000,null,25)
    ]},
    {id:'B',exe,logHash:'2'.repeat(64),rows:[
      row(300,4,2000,2000,1200,4000,100,null),
      row(100,1,1000,3000,1200,2000,300,null)
    ]}
  ];
}

function sample(id,meanMs,minMs,maxMs,listedFrames=400){
  return {id,frames:400,listedFrames,meanMs,minMs,maxMs};
}

test('rank by the smaller run mean, normalizing each clock and weighting frames before comparing',()=>{
  const inputs=runs(),before=structuredClone(inputs);
  const result=summarizeStages(inputs);
  assert.deepEqual(inputs,before);
  assert.equal(result.performanceVerdict,null);
  // Tied minima come from different runs. Stage names resolve the tie.
  assert.deepEqual(result.ranked,[
    {key:slow,minRunMs:2.5,samples:[sample('A',2.5,2,4),sample('B',3.5,2,4)]},
    {key:compute,minRunMs:1.75,samples:[sample('A',1.75,1.5,2.5),sample('B',2.25,2,3)]},
    {key:pixel,minRunMs:1.75,samples:[sample('A',2.5,1,3),sample('B',1.75,1,2)]},
    {key:fast,minRunMs:1.2,samples:[sample('A',1.75,1,2),sample('B',1.2,1.2,1.2)]}
  ]);
});

test('unlisted intervals stay unknown, even when a different run is fully listed at the 25 us cutoff',()=>{
  const {partial}=summarizeStages(runs());
  assert.equal(partial.length,2);
  assert.deepEqual(partial.find(x=>x.key===sparse),{
    key:sparse,minRunMs:null,samples:[sample('A',null,null,null,100),sample('B',0.15,0.1,0.3)]
  });
  assert.deepEqual(partial.find(x=>x.key===once),{
    key:once,minRunMs:null,samples:[sample('A',0.025,0.025,0.025),sample('B',null,null,null,0)]
  });
});

test('reject empty and truncated evidence, duplicate identities and different engines',()=>{
  assert.throws(()=>summarizeStages([]));
  assert.throws(()=>summarizeStages(runs().slice(0,1)));
  for(const change of [
    (a,b)=>{b.rows=[];},
    (a,b)=>{b.rows.pop();},
    (a,b)=>{b.id=a.id;},
    (a,b)=>{b.logHash=a.logHash;},
    (a,b)=>{b.exe='9'.repeat(64);},
    (a,b)=>{a.exe=b.exe='f'.repeat(63);},
    (a,b)=>{b.logHash='g'.repeat(64);}
  ]){
    const input=runs();
    change(...input);
    assert.throws(()=>summarizeStages(input));
  }
});

test('reject duplicate keys, invalid stages and subthreshold entries even when both partitions still balance',()=>{
  const duplicate=runs(),g=duplicate[0].rows[0].graphics;
  const first=g.entries[0];
  first.ticks/=2;
  g.entries.push({...first});
  assert.throws(()=>summarizeStages(duplicate));
  for(const key of ['unknown.'+'a'.repeat(16),'pixel.'+'a'.repeat(15)]){
    const input=runs();
    input[1].rows[1].graphics.entries[0].key=key;
    assert.throws(()=>summarizeStages(input));
  }
  const input=runs(),last=input[0].rows[1].graphics;
  last.entries.find(e=>e.key===once).ticks--;
  last.draw_tail++;
  assert.throws(()=>summarizeStages(input));
});

test('enforce each tick partition independently and require a usable clock and frame count',()=>{
  for(const edit of [
    g=>{g.draw++;},g=>{g.compute--;},g=>{g.draw_tail++;g.compute_tail--;},
    g=>{g.hz=0;},g=>{g.entries.pop();}
  ]){
    const input=runs();
    edit(input[1].rows[1].graphics);
    assert.throws(()=>summarizeStages(input));
  }
  const input=runs();
  input[0].rows[0].frames=0;
  assert.throws(()=>summarizeStages(input));
});
