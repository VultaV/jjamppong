import assert from 'node:assert/strict';
import {test} from 'node:test';
import {incident,fenceSample} from './lmb-relay-review.mjs';
import {evaluate} from './pilot-check.mjs';
import {phase} from './water-auto.mjs';

test('trial 20 has no timed world interval and does not establish removal',()=>{
 const r=incident();
 assert.deepEqual(r.wait.values,['30','3505','3500']);
 assert.equal(r.stall.values[1],'876');
 assert.equal(r.counts.at(-1).skipped,14);
 assert.equal(r.fenceSamples.length,0);
 assert(!r.validBenchmark);
 for(const log of ['card wait for the relay exceeded LARP_CARD_WAIT_BOUND_S','larp: host GPU failure: card wait']){
   assert.equal(phase(log,true),'fault');
   assert.throws(()=>evaluate(log,['player']),/trial stopped or fault/);
 }
});
test('fence telemetry preserves 64 bits, detects invalid sentinel and avoids cross-queue inference',()=>{
 const row='Jjamppong LMB relay v1 queue=graphics target=18446744073709551614 state=behind gfx_done=18446744073709551613 compute_done=5 copy_done=18446744073709551615 tiles_done=2 gfx_sent=12 compute_sent=5 copy_sent=3 tiles_sent=2 invalid_mask=4 started=20 finished=19';
 assert.equal(fenceSample(row).state,'behind');
 assert.equal(fenceSample(row.replace('613 compute','614 compute').replace('behind','reached')).state,'reached');
 assert.equal(fenceSample(row.replace('613 compute','615 compute').replace('behind','invalid').replace('mask=4','mask=5')).state,'invalid');
 for(const bad of [row.replace('mask=4','mask=0'),row.replace('behind','reached'),row.replace('613 compute','616 compute'),row+' target=3'])assert.throws(()=>fenceSample(bad));
});
