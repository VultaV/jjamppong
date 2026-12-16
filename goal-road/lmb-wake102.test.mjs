import test from 'node:test';
import assert from 'node:assert/strict';
import {wakeFloor,replayWake} from './lmb-wake102.mjs';
import {transform} from './lmb-arm102-source.mjs';

test('the earlier floor applies only after PLAYER on 102',()=>{
  assert.equal(wakeFloor('pad-102',['player']),17000);
  for(const arm of ['','pad-95','pad-101','pad-103','pad-0102','pad-1020','pad-102/'])
    assert.equal(wakeFloor(arm,['player']),22000);
  for(const steps of [[],['wake'],['player','wake']])
    assert.equal(wakeFloor('pad-102',steps),22000);
});

test('101 first report leaves only 47 ms for a 950 ms stability check',()=>{
  const r=replayWake({arm:'pad-101',firstWakeMs:17447,gameplayMs:22850});
  assert.deepEqual(r,{floorMs:22000,expiresMs:22047,startMs:22000,earliestMs:22950,
    fitsFirstReport:false,observedWithinWindow:null});
});

test('102 recorded wake fits its first report',()=>{
  const r=replayWake({arm:'pad-102',firstWakeMs:18384,commandMs:21558});
  assert.deepEqual(r,{floorMs:17000,expiresMs:22984,startMs:18384,earliestMs:19334,
    fitsFirstReport:true,observedWithinWindow:true});
});

test('time boundaries honor both stability and report age',()=>{
  const poll=commandMs=>replayWake({arm:'pad-102',firstWakeMs:16000,commandMs}).observedWithinWindow;
  assert.equal(poll(17949),false);
  assert.equal(poll(17950),true);
  assert.equal(poll(20600),true);
  assert.equal(poll(20601),false);
});

test('gameplay takes precedence even on the first eligible tick',()=>{
  const r=replayWake({arm:'pad-102',firstWakeMs:18000,gameplayMs:18950,commandMs:18950});
  assert.equal(r.fitsFirstReport,false);
  assert.equal(r.observedWithinWindow,false);
});

test('invalid timing and unrelated trial identifiers cannot produce a replay',()=>{
  for(const patch of [{arm:'pad-103'},{firstWakeMs:-1},{firstWakeMs:Number.MAX_SAFE_INTEGER},
    {gameplayMs:NaN},{commandMs:'21558'},{commandMs:18000.5}])
    assert.throws(()=>replayWake({arm:'pad-102',firstWakeMs:18000,...patch}));
});

test('controller transform rejects other source snapshots without mutating input',()=>{
  const source=Buffer.from('example');
  assert.throws(()=>transform(source));
  assert.equal(source.toString(),'example');
});
