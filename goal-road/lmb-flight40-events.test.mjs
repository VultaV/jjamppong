import test from 'node:test';
import assert from 'node:assert/strict';
import {batches} from './lmb-flight40-events.mjs';
const raw=[
 'Jjamppong flight v1 why=slow q=0 target=1 id=1 frame=5 started=8 finished=5 kind=1 lists=2 runs=2 ordinal=0 copy=7 other=0 enqueued=10 waits=2 pending=1',
 'Jjamppong flight end v1 why=slow q=0 target=1 last=1 missing=0',
 'Jjamppong LMB paging v1 target=1 state=sampled enqueued=22 waits=3 published=1 seen=1 matched=1 reached=0 behind=1 invalid=0 truncated=0 ordinal=3 wanted=7 done=3'
].join('\n');
test('paging gate separates later waits, possible earlier waits and partial samples',()=>{
 const result=s=>batches(s)[0].classification;
 assert.equal(result(raw),'observed-page-wait-postdates-target');
 assert.equal(result(raw.replace('ordinal=3','ordinal=2')),'possible-earlier-page-wait');
 for(const change of [['published=1','published=2'],['waits=2','waits=18446744073709551615']]){
   const sample=raw.replace(...change);
   assert.equal(result(change[0]==='published=1'?sample.replace('truncated=0','truncated=1'):sample),'inconclusive');
 }
 const settled=raw.replace('reached=0 behind=1','reached=1 behind=0').replace('ordinal=3 wanted=7 done=3','ordinal=0 wanted=0 done=0');
 assert.equal(result(settled),'no-outstanding-page-wait-observed');
});
test('ring replay rejects a torn, misidentified or truncated packet',()=>{
 for(const change of [['done=3','done=8'],['id=1','id=7'],['q=0','q=1'],['lists=2','lists=-1'],['kind=1','kind=3'],['seen=1','seen=0'],['ordinal=3','ordinal=5']])
   assert.throws(()=>batches(raw.replace(...change)));
 assert.throws(()=>batches(raw.split('\n').slice(0,2).join('\n')));
});
test('present tags require the new producer and one graphics copy list',()=>{
 const next=raw.replace('kind=1 lists=2 runs=2','kind=7 lists=1 runs=1');
 const typed=s=>batches(s,{presentTagged:true});
 assert.throws(()=>batches(next));
 assert.equal(typed(next)[0].rows[0].kind,7);
 for(const [before,after] of [['q=0','q=1'],['runs=1','runs=2'],['lists=1','lists=0'],['ordinal=0','ordinal=1'],['kind=7','kind=8']])
   assert.throws(()=>typed(next.replaceAll(before,after)));
});
