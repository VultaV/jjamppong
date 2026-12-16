import test from 'node:test';
import assert from 'node:assert/strict';
import {account} from './lmb-account105.mjs';
const time=n=>new Date(n).toISOString();
const row=(start,gamePct=80)=>({t0:time(start),t1:time(start+1000),gamePct,dwmPct:12,otherPct:1,totalPct:gamePct+13,added:0,removed:0,invalid:0,paired:30});
test('measure only the overlap and keep sums above 100',()=>{
  const m=account([row(0),row(1000,95)],{startUtc:time(500),endUtc:time(2000)});
  assert.equal(m.totalPct,103);assert.equal(m.gamePct,90);assert.equal(m.maxTotal,108);assert(m.continuous);
  assert.equal(m.causalSpeedup,null);
});
test('valid zeros are distinct from an unavailable or reset game counter',()=>{
  for(const changes of [{gamePct:null,totalPct:null},{invalid:1},{paired:0}]){
    const m=account([row(0,0),{...row(1000),...changes}]);
    assert.equal(m.gamePct,0);assert.equal(m.invalidSamples,1);
    assert.equal(m.coveragePct,50);assert(!m.continuous);
  }
});
test('reject bad clocks and inconsistent sums, report missing intervals and churn',()=>{
  assert.throws(()=>account([row(0),row(980)]));
  assert.throws(()=>account([{...row(0),totalPct:101}]));
  assert.throws(()=>account([{...row(0),gamePct:-1}]));
  const m=account([row(0),{...row(2000),removed:1}]);
  assert.equal(m.changed,1);assert.equal(m.coveragePct,66.66667);
});
