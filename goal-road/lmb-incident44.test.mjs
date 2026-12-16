import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {decodeTiles} from './pilot-tile-log.mjs';
import {replay,lifetime,incident} from './lmb-incident44.mjs';

const trace=decodeTiles(read(join(location('lmb-pad-44').run,'play.log.err')).toString());
const mutate=(match,patch)=>({...trace,events:trace.events.map(x=>match(x)?{...x,...patch}:x)});

test('actual 4 MiB control reproduces all recorded placements and retired generations',()=>{
 const a=replay(trace,4,37);
 assert.deepEqual([a.created,a.takes,a.returns,a.becameEmpty,a.released,a.liveMiB],[143,6069,2903,36,35,368.5]);
 assert.deepEqual(a.targetPlacement,[{slot:20,released:true,remainingLiveMiB:0}]);
 assert.throws(()=>replay(mutate(x=>x.seq===1212,{slot:19}),4,37),/control slot/);
 assert.throws(()=>replay(mutate(x=>x.seq===1212,{offset:65536}),4,37),/control offset/);
 assert.throws(()=>replay(mutate(x=>x.seq===20858,{generation:1}),4,37),/control releases/);
});
test('all models preserve recorded live bytes; increasing capacity need not reduce retained bytes',()=>{
 const rows=[4,8,16,32,64,128].map(m=>replay(trace,m,37));
 assert(rows.every(x=>x.liveMiB===368.5&&x.returns===2903&&x.takes===6069));
 assert.deepEqual(rows.map(x=>x.released),[35,13,4,0,0,0]);
 assert.deepEqual(rows.map(x=>x.remainingCapacityMiB),[432,472,512,576,576,640]);
 assert.equal(rows[3].targetPlacement[0].remainingLiveMiB,1);
});
test('incomplete journals, unknown returns and allocations after retirement cannot be silently modeled',()=>{
 for(const patch of [{available:false},{wrapped:1},{missed:1}]){
  assert.throws(()=>replay({...trace,...patch},32,37),/incomplete/);
  assert.throws(()=>lifetime({...trace,...patch},37));
 }
 assert.throws(()=>replay(mutate(x=>x.seq===19721,{offset:1}),16,37),/unmatched/);
 assert.throws(()=>replay({...trace,events:[...trace.events,trace.events.find(x=>x.action==='take')]},16,37),/fragmented/);
});
test('generation 37 had 64 continuous chunks, a common unmap submission and no conflict starts in that range',()=>{
 const a=lifetime(trace,37);
 assert.deepEqual([a.buffer,a.chunkRange,a.pieces,a.refitConflictCount,a.refitConflictStartsInRange],[3,[1072,1135],64,46,0]);
 assert.deepEqual(a.finishedMinusSentStarted,[0,0]);
 assert.deepEqual(a.nullSentToReturnUs,[14443,14452]);
 assert.throws(()=>lifetime(mutate(x=>x.seq===19720,{started:9}),37));
 assert.throws(()=>lifetime(mutate(x=>x.seq===1212,{chunk:1073}),37));
});
test('fault receipt verifies five changed settings and never reports a completed minute',async()=>{
 const r=await incident();
 assert.equal(r.quality.length,5);
 assert.equal(r.exit.code,0x887a0005);
 assert.equal(r.window,null);
 assert.equal(r.completed,false);
 assert.equal(r.journal.count,22658);
 assert.equal(r.returns.negativeDelta,0);
 assert.equal(r.returns.matched,r.burst.returns);
});
