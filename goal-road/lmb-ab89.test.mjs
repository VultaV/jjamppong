import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodePair,checkTotals} from './lmb-ab89.mjs';

const shader='2dc364df5d3278b8';
const stamp=n=>'2026-12-16T09:10:11.'+String(n).padStart(9,'0')+'Z';
const line=(n,a=64,b=66)=>stamp(n)+'  INFO larp_gpu::jjam_ab: Jjamppong GPU pair89 v1 queue=graphics'+
  ' frames='+(a+b)+' hz=100000000 a_count='+a+' a_ticks='+(a*100000)+' b_count='+b+' b_ticks='+(b*90000);

// One logical FinalGather invocation spans four ExecuteIndirect calls.
// The graphics queue timestamps cover the whole invocation, once per frame.
function fixture(){
  const pairs=[decodePair(line(1)),decodePair(line(5,66,65))];
  return [pairs,stamp(0),pairs.map((p,i)=>({
    frames:p.frames,end:stamp(4*i+4),
    graphics:{at:stamp(4*i+2),hz:p.hz,entries:[
      {key:'compute.940c2635dc1312f4',ticks:7000000},
      {key:'compute.'+shader,ticks:p.a_ticks+p.b_ticks}
    ]},
    compute:{kinds:0,total:0,entries:[]}
  }))];
}

test('decode a complete AB89 record without losing sub-millisecond time or integer ticks',()=>{
  assert.deepEqual(decodePair(line(1)),{
    at:stamp(1),queue:'graphics',frames:130,hz:100000000,
    a_count:64,a_ticks:6400000,b_count:66,b_ticks:5940000
  });
});

test('reject other experiments, malformed records and unsafe numbers',()=>{
  const s=line(1);
  for(const bad of [
    s.replace('pair89','pair'),s.replace('pair89','pair81'),s.replace('v1','v2'),
    s.replace('jjam_ab','jjam_sums'),s.replace('graphics','copy'),
    s.replace('12-16','02-30'),s.replace('Z',''),s+'\n'+s,
    s.replace(' a_count=64',''),s.replace('b_ticks','a_ticks'),s+' extra=1',
    s.replace('6400000','9007199254740992'),s.replace('6400000','6.4e6'),s.replace('64 ','-64 ')
  ])assert.throws(()=>decodePair(bad),bad);
});

test('sum both arms under 2dc3 and retain every interval including an odd frame count',()=>{
  const result=checkTotals(...fixture());
  assert.equal(result.shader,shader);
  assert.equal(result.precedingEnd,stamp(0));
  assert.deepEqual(result.proof,[
    {end:stamp(4),frames:130,ticks:12340000,count:130},
    {end:stamp(8),frames:131,ticks:12450000,count:131}
  ]);
  assert.deepEqual(result.possibleStarts,[1]);
  assert.equal(result.deltaPct,-10);
  assert.equal(result.autoAdopt,false);
  assert.equal(result.performanceVerdict,null);
});

test('a pair may immediately precede its graphics sum at the same timestamp',()=>{
  const f=fixture();
  f[0][0].at=f[2][0].graphics.at;
  assert.equal(checkTotals(...f).proof.length,2);
});

for(const [name,change] of Object.entries({
  'empty window':([p,,r])=>{p.length=r.length=0},
  'missing interval':([p])=>p.pop(),
  'extra interval':([p])=>p.push(p[1]),
  'duplicate replacing a valid interval':([p])=>p[1]=p[0],
  'out of order':([p])=>p.reverse(),
  'pair at preceding end':([p])=>p[0].at=stamp(0),
  'pair at previous report end':([p])=>p[1].at=stamp(4),
  'pair after graphics sum':([p])=>p[0].at=stamp(3),
  'graphics sum after report end':([,,r])=>r[0].graphics.at=stamp(5),
  'compute pair':([p])=>p[0].queue='compute',
  'active compute kinds':([,,r])=>r[0].compute.kinds=1,
  'active compute ticks':([,,r])=>r[0].compute.total=1,
  'hidden compute entry':([,,r])=>r[0].compute.entries.push({key:'compute.'+shader,ticks:1}),
  'missing shader group':([,,r])=>r[0].graphics.entries.pop(),
  'wrong stage':([,,r])=>r[0].graphics.entries[1].key='pixel.'+shader,
  'duplicate shader group':([,,r])=>r[0].graphics.entries.push(r[0].graphics.entries[1]),
  'wrong report frames':([,,r])=>r[0].frames++,
  'different clocks':([p])=>p[0].hz++,
  'zero clock on both sides':([p,,r])=>p[0].hz=r[0].graphics.hz=0,
  'one tick missing':([p])=>p[0].a_ticks--,
  'missing tick field':([p])=>delete p[1].b_ticks,
  'empty B arm with preserved total':([p])=>{p[0].a_ticks+=p[0].b_ticks;p[0].b_ticks=0},
  'balanced counts one short':([p])=>p[0].b_count--,
  'individually balanced intervals that cannot be adjacent':([p])=>{
    [p[1].a_count,p[1].b_count]=[p[1].b_count,p[1].a_count];
  },
  'counting four parts per frame':([p])=>p[0].a_count=p[0].b_count=260,
  'opposite count errors across intervals':([p])=>{p[0].b_count--;p[1].b_count++},
  'absolute imbalance despite matching frames':([p])=>{p[0].a_count--;p[0].b_count++},
  'relative imbalance despite matching frames':([p,,r])=>{
    p[0].a_count=9;p[0].b_count=11;p[0].frames=r[0].frames=20;
  }
}))test('reject '+name,()=>{
  const f=fixture();
  change(f);
  assert.throws(()=>checkTotals(...f));
});
