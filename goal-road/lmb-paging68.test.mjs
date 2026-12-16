import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLmb} from './lmb-log-evidence.mjs';
const flight='2030-01-01T00:00:00.123456Z INFO larp_gpu::host::flight40: Jjamppong flight v1 why=boot q=0 target=3545 id=3545 frame=800 started=3510 finished=3509 kind=7 lists=1 runs=1 ordinal=0 copy=900 other=0 enqueued=26 waits=1 pending=0';
const sample='2030-01-01T00:00:00.123528Z WARN larp_gpu::residency: Jjamppong LMB paging v1 target=3545 state=sampled enqueued=26 waits=1 published=0 seen=0 matched=0 reached=0 behind=0 invalid=0 truncated=0 ordinal=0 wanted=0 done=0';
const together=(a,b=sample)=>a+'\n'+b;
test('sampled paging serial is historical only when queue evidence agrees',()=>{
  assert.deepEqual(parseLmb(together(flight)),parseLmb(sample.replace('waits=1','waits=0')));
  for(const bad of ['',flight+'\n'+flight,flight.replace('waits=1','waits=0'),flight.replace('pending=0','pending=1'),
     flight.replace('enqueued=26','enqueued=28'),flight.replace('123456','103456'),flight.replace('123456','123599')])
    assert.throws(()=>parseLmb(together(bad)));
});
test('pending, invalid, incomplete or changed paging observations still fail closed',()=>{
  for(const key of ['published','seen','matched','reached','behind','invalid','truncated','ordinal','wanted','done'])
    assert.throws(()=>parseLmb(together(flight,sample.replace(key+'=0',key+'=1'))));
  for(const change of ['waits=2','waits=-1','waits=01','waits=18446744073709551615'])
    assert.throws(()=>parseLmb(together(flight,sample.replace('waits=1',change))));
});

test('multiple historical waits require matching queue counts at the same boot sample',()=>{
 const both=(line,n)=>line.replace('waits=1','waits='+n);
 for(const n of [2,26]){
   assert.deepEqual(parseLmb(together(both(flight,n),both(sample,n))),parseLmb(both(sample,0)));
   for(const bad of [flight,both(flight,n).replace('pending=0','pending=1'),both(flight,n).replace('123456','100000')])
     assert.throws(()=>parseLmb(together(bad,both(sample,n))));
 }
 for(const n of [27,'02','9007199254740992'])assert.throws(()=>parseLmb(together(both(flight,n),both(sample,n))));
});

test('a single boot observation must be within the precise ten millisecond window',()=>{
 const shift=(line,t)=>line.replace('123456',t);
 assert.doesNotThrow(()=>parseLmb(together(shift(flight,'113528'))));
 for(const invalid of [together(shift(flight,'113527')),together(shift(flight,'123528001')),
    together(flight,sample+'\n'+sample),together(flight,sample.replace('26 waits','026 waits'))])
    assert.throws(()=>parseLmb(invalid));
});
