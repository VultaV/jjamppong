import test from 'node:test';
import assert from 'node:assert/strict';
import {decodePair,paired} from './lmb-ab78.mjs';

const line='2040-02-29T10:01:02.123456Z  INFO larp_gpu::jjam_ab: Jjamppong GPU pair v1 queue=graphics frames=130 hz=10000000 a_count=65 a_ticks=10000 b_count=65 b_ticks=11000';
const base=decodePair(line);
function row(i,changes={}){
  return {...base,at:'2040-02-29T10:01:02.12345600'+i+'Z',...changes};
}

test('parse exact v1 records and horizontal whitespace, distinguish an idle compute queue',()=>{
  assert.deepEqual(base,{at:'2040-02-29T10:01:02.123456Z',queue:'graphics',frames:130,
    hz:10000000,a_count:65,a_ticks:10000,b_count:65,b_ticks:11000});
  assert.deepEqual(decodePair('\t'+line.replaceAll(' ',' \t')+'  \r'),base);
  const compute=decodePair(line.replace('graphics','compute').replace(/hz=.*/,'hz=0 a_count=0 a_ticks=0 b_count=0 b_ticks=0'));
  assert.equal(compute.queue,'compute');
  assert.throws(()=>paired([compute]),/graphics queue/);
  assert.throws(()=>paired([{...base,queue:'compute'}]),/graphics queue/);
});

test('reject invalid UTC, loose prefix, field reordering, extra content and non-integer input',()=>{
  for(const [from,to] of [
    ['2040','2041'],['10:01:02','24:00:00'],['Z','+00:00'],['.123456','.1234567890'],
    ['INFO','WARN'],['jjam_ab','jjam_sums'],['v1','v10'],['graphics','copy'],
    ['frames=130 hz=10000000','hz=10000000 frames=130'],['a_count','b_count'],
    ['a_ticks=10000','a_ticks=-1'],['65','1.5'],['65','1e4'],['65','9007199254740992'],
    [' b_ticks=11000',''],[' b_ticks','\nb_ticks']
  ])assert.throws(()=>decodePair(line.replace(from,to)),assert.AssertionError);
  for(const bad of [null,'',line+' flag=1',line+'\n'+line,'prefix '+line])assert.throws(()=>decodePair(bad));
});

test('pool by measured stretch counts after per-clock conversion, never by frame count',()=>{
  const rows=[
    row(1,{frames:210,hz:1000000,a_count:60,a_ticks:60000,b_count:60,b_ticks:30000}),
    row(2,{frames:30,hz:2000000,a_count:180,a_ticks:1080000,b_count:180,b_ticks:1350000})
  ];
  const before=structuredClone(rows),g=paired(rows);
  assert.deepEqual(rows,before);
  assert.equal(g.shader,'39f0e9aeb156a61c');
  assert.equal(g.unit,'ms/stretch');
  assert.equal(g.intervals,2);
  assert.deepEqual([g.aCount,g.bCount],[240,240]);
  assert.deepEqual([g.aMsPerStretch,g.bMsPerStretch,g.deltaMsPerStretch,g.deltaPct],[2.5,2.9375,0.4375,17.5]);
  assert.deepEqual(g.rows.map(r=>r.deltaPct),[-50,25]);
  assert.deepEqual(g.consistency,{
    counts:{b_shorter:1,b_longer:1,equal:0},pooledDirection:'b_longer',unanimousDirection:false,
    minDeltaPct:-50,medianDeltaPct:-12.5,maxDeltaPct:25,matchedWeightDeltaPct:17.5,
    directionChangesWithMatchedWeights:false
  });
  assert.doesNotMatch(JSON.stringify(g),/msPerFrame/i);
  assert(g.criteria.length&&g.limits.length);
  assert.equal(g.performanceVerdict,null);
  assert.equal(g.autoAdopt,false);
});

test('flag a reversal under shared weights even when both individual intervals favor B',()=>{
  const g=paired([
    row(1,{hz:1000000,a_count:20,a_ticks:200000,b_count:22,b_ticks:217800}),
    row(2,{hz:1000000,a_count:22,a_ticks:22000,b_count:20,b_ticks:19800})
  ]);
  assert.deepEqual([g.aCount,g.bCount],[42,42]);
  assert(g.deltaPct>0);
  assert.equal(g.consistency.matchedWeightDeltaPct,-1);
  assert.equal(g.consistency.counts.b_shorter,2);
  assert(g.consistency.directionChangesWithMatchedWeights);
  assert.equal(g.consistency.unanimousDirection,false);
});

test('unanimous improvement, exact ties and a single report never authorize adoption',()=>{
  const g=paired([row(1),row(2),row(3)].map(r=>({...r,b_ticks:9000})));
  assert.equal(g.deltaPct,-10);
  assert.equal(g.consistency.medianDeltaPct,-10);
  assert(g.consistency.unanimousDirection);
  assert.equal(g.performanceVerdict,null);
  assert.equal(g.autoAdopt,false);
  const tie=paired([row(1,{b_ticks:10000})]);
  assert.equal(tie.consistency.counts.equal,1);
  assert.equal(tie.consistency.unanimousDirection,false);
});

test('reject any missing, incomplete, duplicate or chronologically inconsistent evidence',()=>{
  for(const input of [null,[],[null],[base,null],[base,,row(2)],[base,row(0)],[row(2),row(1)],
    [row(1),row(2,{queue:'other'})],[row(1),row(2,{at:'not UTC'})],[line]])
    assert.throws(()=>paired(input),assert.AssertionError);
  for(const name of ['frames','hz','a_count','a_ticks','b_count','b_ticks']){
    const partial=row(2);
    delete partial[name];
    assert.throws(()=>paired([row(1),partial]),/wrong fields/);
    for(const bad of [0,null,undefined,1.25,'10',NaN,-1,Number.MAX_SAFE_INTEGER+1])
      assert.throws(()=>paired([row(1),row(2,{[name]:bad})]),/invalid/);
  }
});

test('count gates reject absolute and relative imbalance within each interval before pooling',()=>{
  for(const [a,b] of [[120,123],[5,6],[1,3]]){
    assert.throws(()=>paired([row(1,{a_count:a,b_count:b}),row(2,{a_count:b,b_count:a})]),/unbalanced/);
  }
  const n=Number.MAX_SAFE_INTEGER;
  assert.throws(()=>paired([row(1,{a_count:n,b_count:n})]),/unsafe combined/);
});

import {checkTotals} from './lmb-ab78.mjs';

function pairedReports(){
  const p=[row(1),row(5)],preceding='2040-02-29T10:01:02.123456000Z';
  const rows=p.map((s,i)=>({
    frames:130,end:row(4*i+4).at,
    graphics:{hz:s.hz,at:row(4*i+2).at,entries:[{key:'compute.39f0e9aeb156a61c',ticks:s.a_ticks+s.b_ticks}]},
    compute:{kinds:0,total:0,entries:[]}
  }));
  return {p,preceding,rows};
}

test('require every group total, clock, queue and frame count to match the pair',()=>{
  const {p,preceding,rows}=pairedReports();
  const out=checkTotals(p,preceding,rows);
  assert.equal(out.proof.length,2);
  assert.equal(out.proof[0].ticks,21000);
  assert.equal(out.proof[1].count,130);
  assert.throws(()=>checkTotals(p.slice(1),preceding,rows),/coverage/);
  for(const mutate of [
    r=>r.graphics.hz++, r=>r.frames++, r=>r.compute.total++, r=>r.compute.kinds++,
    r=>r.graphics.entries[0].ticks++,r=>r.graphics.entries.pop(),
    r=>r.graphics.entries.push(r.graphics.entries[0]), r=>r.graphics.entries[0].key='compute.ffffffffffffffff'
  ]){
    const copy=structuredClone(rows);mutate(copy[1]);
    assert.throws(()=>checkTotals(p,preceding,copy));
  }
});
test('one pair per report using sub-millisecond timestamps',()=>{
  const {p,preceding,rows}=pairedReports();
  for(const at of [row(3).at,row(4).at,row(7).at,row(8).at]){
    assert.throws(()=>checkTotals([p[0],{...p[1],at}],preceding,rows),/outside/);
  }
  assert.throws(()=>checkTotals(p,p[0].at,rows),/outside/);
});
