import {test} from 'node:test';
import assert from 'node:assert/strict';
import {model,simulate} from './lmb-hold50.mjs';

const MiB=1048576;
const open=()=>false;
function trace(rows,missed=0){
  const events=[];
  for(const [frame,started,finished,generation] of rows){
    const append=(action,bytes)=>events.push({seq:events.length+1,us:events.length,
      action,frame,started,finished,generation,bytes});
    if(generation){
      append('returning',65536);
      append('release',4*MiB);
    }else append('nullSent',0);
  }
  return {available:true,wrapped:0,missed,events};
}
test('the release watermark is captured once and both gates are required',()=>{
  const first=[10,40,39,7];
  for(const row of [[11,43,42],[12,43,39],[13,47,39]]){
    const r=simulate(trace([first,row]),7,1,open);
    assert.equal(r.target.heldAtLastEvent,true);
    assert.equal(r.drains.length,0);
  }
  const r=simulate(trace([first,[12,45,40,8]]),7,1,open);
  assert.equal(r.admitted,2);
  assert.equal(r.target.heldAtLastEvent,false);
  assert.deepEqual(r.drains,[{firstObservedAt:3,frame:12,finished:40,count:1,includesTarget:true}]);
});
test('cap or pressure bypasses the incoming heap without evicting an old one',()=>{
  const t=trace([[10,40,39,7],[10,40,39,8]]);
  const hold=simulate(t,7,1,open);
  assert.equal(hold.capacityBypass,1);
  assert.equal(hold.target.heldAtLastEvent,true);
  assert.equal(simulate(t,8,1,open).target.reason,'capacity');
  assert.equal(simulate(t,8,48,open,{maxBytes:4*MiB}).target.reason,'capacity');
  const p=simulate(t,7,2,x=>x.generation===8);
  assert.equal(p.target.heldAtLastEvent,true);
  assert.equal(p.pressureBypass,1);
  assert.equal(simulate(t,8,2,()=>null).unknownBypass,2);
  assert.equal(simulate(t,8,2,()=>true).admitted,0);
  assert.throws(()=>simulate(t,7,49,open),/capacity/);
  assert.throws(()=>simulate(t,7,48,open,{maxBytes:193*MiB}),/capacity/);
});
test('a conservative reserve consumes slots without adding journal events',()=>{
  const t=trace([[10,40,39,7],[10,40,39,8]],2);
  const copy=structuredClone(t);
  assert.equal(simulate(t,8,3,open).target.reason,'admitted');
  const r=simulate(t,8,3,open,{reserved:2});
  assert.equal(r.target.reason,'capacity');
  assert.equal(r.peakIncludingReserveMiB,12);
  assert.equal(r.peakObservedHeaps,1);
  assert.deepEqual(t,copy);
  assert.throws(()=>simulate(t,8,3,open,{reserved:3}),/reserve/);
});
test('unrecognized releases, partial journals and bad clocks fail closed',()=>{
  const t=trace([[10,40,39,7],[10,40,39,8]]);
  for(const patch of [{wrapped:1},{missed:3},{available:false}]){
    assert.throws(()=>simulate({...t,...patch},7,2,open),/journal/);
  }
  for(const [index,patch] of [[0,{action:'take'}],[1,{seq:3}],[1,{bytes:MiB}],
    [1,{generation:9}],[2,{frame:9}],[2,{us:0}],[2,{finished:41}],[2,{started:38}]]){
    const copy=structuredClone(t);
    Object.assign(copy.events[index],patch);
    assert.throws(()=>simulate(copy,7,2,open));
  }
  assert.throws(()=>simulate(trace([[10,40,39,7],[10,40,39,7]]),7,2,open),/duplicate/);
  assert.throws(()=>simulate(t,9,2,open),/target/);
});
test('pinned 44 and 49 incidents separate the tile tail from removal and missing observations',()=>{
  const [a,b]=model().trials;
  assert.deepEqual([a.dred.generation,a.release.seq,a.lastTileEvent.seq,a.targetChecks.tailUsDelta],
    [37,20858,22658,4972]);
  assert.deepEqual(a.journal.possibleReleaseCount,[35,35]);
  assert.deepEqual(a.runs.map(r=>r.open.target.heldAtLastEvent),[false,true,true]);
  assert.deepEqual(a.runs.map(r=>r.open.capacityBypass),[27,11,0]);
  assert.deepEqual(a.runs.map(r=>r.open.peakIncludingReserveMiB),[32,96,140]);
  assert.equal(a.runs[0].open.target.ordinalInFrame,13);
  assert.deepEqual([b.dred.generation,b.release.seq,b.lastTileEvent.seq,b.targetChecks.tailUsDelta],
    [45,24099,24153,359]);
  assert.deepEqual(b.journal.possibleReleaseCount,[46,48]);
  assert.deepEqual(b.runs.map(r=>r.open.capacityBypass),[36,20,0]);
  assert.deepEqual(b.runs.map(r=>r.open.peakIncludingReserveMiB),[32,96,176]);
  assert.deepEqual(b.runs.map(r=>r.reserveAllMisses.peakIncludingReserveMiB),[32,96,184]);
  for(const r of b.runs){
    assert(r.open.target.heldAtLastEvent&&r.reserveAllMisses.target.heldAtLastEvent);
    assert.deepEqual(r.open.drains.map(d=>d.firstObservedAt),[23162,23940]);
    assert.equal(r.open.endObservedHeaps,1);
  }
  assert.deepEqual([a.targetChecks.contextFinishedMinusRequired,b.targetChecks.contextFinishedMinusRequired],[5,-5]);
  for(const t of [a,b]){
    assert.equal(t.context.frame,null);
    assert.equal(t.targetChecks.heldAtDeviceRemoval,null);
    assert.equal(t.budgetAtRelease,null);
    assert(t.context.line<t.dred.line&&t.dred.line<t.releaseLine&&t.releaseLine<t.tailLine);
    for(const r of t.runs){
      assert.equal(r.pressureAtTarget.target.reason,'pressure');
      assert.equal(r.pressureThroughout.peakObservedHeaps,0);
      assert.equal(r.pressureThroughout.pressureBypass,t.journal.observedReleases);
    }
  }
});
