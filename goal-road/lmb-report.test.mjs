import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLmb} from './lmb-report.mjs';
import {phase} from './water-auto.mjs';
const prefix='2026-12-15T14:43:01.000Z  INFO ';
const budget=prefix+'larp_gpu::lmb_budget: Jjamppong LMB budget v1 through=600 dedicated=17179869184 eligible=true looks=530 invalid=1 over=66 streak=4 max_streak=14 cooldown=0 candidates=1 would_trim=1 system=131072 used=131090 max_over=324\n';
const discard=prefix+'larp_gpu::lmb_discard: Jjamppong LMB discard v1 ms=15502 cumulative=true rows=[[1, 50, 2, 45, 55, 20, 11, 10], [3, 4, 0, 1, 3, 0, 0, 0]]\n';
test('Budget pauses, missing locks and overlapping flags stay distinct',()=>{
  const t=parseLmb(budget+prefix+'larp_gpu::lmb_budget: Jjamppong LMB budget unavailable v1\n'+discard);
  assert.equal(t.missed,1);assert.equal(t.budgets[0].would_trim,1);
  assert.equal(t.discard[0].total,102);assert.equal(t.discard[0].uavOnly,58);
});
test('Incomplete, untrusted or reset counters cannot certify an observation',()=>{
 for(const s of [budget.replace('eligible=true','eligible=false'),budget.replace('looks=530','looks=9'),
   budget+budget.replace('66','55'),budget.replace('max_streak=14','max_streak=9'),
   discard.replace('[3,','[1,'),discard.replace('50, 2,','50,'),discard.replace('true','false')])
   assert.throws(()=>parseLmb(s));
});
test('PLAYER watcher permits no input on earlier activity, fault or rendering',()=>{
 const qa=prefix+'larp_hle::modules::gameinput::bench: Jjamppong QA pad ready\n';
 assert.equal(phase('',true),'waiting-pad');assert.equal(phase(qa,false),'waiting-player');
 assert.equal(phase(qa,true),'verify-player');
 assert.equal(phase(qa+qa,true),'existing-command');
 assert.equal(phase(qa+'GPU page fault',true),'fault');
 assert.equal(phase(qa+prefix+"larp_gpu::pipeline::make: pipelines: the title's render phases are built, it was held until every queued pipeline was made\n",true),'already-loading');
});
