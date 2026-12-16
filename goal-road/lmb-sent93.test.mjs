import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSent,correlate} from './lmb-sent93.mjs';
const row='2026-12-16T12:00:00.000Z  INFO larp_gpu::host::sent93: JJAM93 ';
const log=['start first=88 span=10 tail=20 count=2 active=0',
 'part=0 rows=[[845, 89, 20, 0, 2, 48, 6, 123, 0, 1], [859, 89, 19, 0, 1, 18446744073709551615, 1, 122, 0, 1]]',
 'end count=2 overflow=0'].map(s=>row+s).join('\n');
const [read,writer]=parseSent(log,88);
const profile={first:88,rows:['absent','unbuilt','pending','encoded','submitted'].map((kind,seq)=>({
 kind,seq,at:'abcd',list:seq<2?read.list:writer.list,hash:seq<2?'hash':'',writer:[2,4].includes(seq)?writer.list:'0',build:[2,4].includes(seq)?'a':'0',thread:1
}))};
const order=(...rows)=>correlate(profile,rows).cases[0].order;
test('list order uses full ID, native index and queue issuance',()=>{
 assert.equal(writer.list,'ffffffffffffffff');assert.equal(order(read,writer),'writer-first-separate');
 assert.equal(order(read,{...writer,submit:20,fence:read.fence}),'writer-first-same-submit');
 assert.equal(order(read,{...writer,submit:20,native:7,fence:read.fence}),'reader-first-same-submit');
 assert.equal(order(read,{...writer,submit:21,fence:'ffffffffffffffff'}),'reader-first-separate');
});
test('ambiguous, repeated or failed list evidence remains inconclusive',()=>{
 assert.equal(order(read),'missing-list');
 assert.equal(order(writer,writer,read),'repeated-list');
 assert.equal(order(read,{...writer,status:1}),'unsent-or-unconfirmed');
 assert.equal(order(read,{...writer,queue:1}),'cross-queue');
 assert.equal(order(read,{...writer,fence:'ffffffffffffffff'}),'inconsistent-fence');
 const missing=correlate({...profile,rows:profile.rows.filter(x=>x.kind!=='encoded')},[read,writer]);
 assert.equal(missing.cases[0].order,'ambiguous-generation');
});
test('reject truncated, corrupt, ambiguous or overflowing telemetry',()=>{
 for(const f of [log.slice(0,-1),log.replace('active=0','active=1'),log.replace('overflow=0','overflow=1'),
 log.replace('part=0','part=1'),log.replace('122','0'),log.replace('615','616'),log.replace(' 48,',' 0,'),
 log.replace('19, 0, 1,','20, 0, 2,'),log.replace('host::sent93','host'),log.replace('88','89')]){
   assert.throws(()=>parseSent(f,88));
 }
});
