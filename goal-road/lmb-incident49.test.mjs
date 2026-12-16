import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {decodeTiles} from './pilot-tile-log.mjs';
import {observed,incident} from './lmb-incident49.mjs';
import {slices} from './lmb-48-targets.mjs';
const run=location('lmb-pad-49').run;
const log=read(join(run,'play.log.err')).toString();
const journal=()=>decodeTiles(log);
const check=t=>observed(t,45,4<<20);
test('crash never has a completed minute; journal omissions remain explicit',()=>{
 const p=incident();
 assert(!p.completed&&p.window===null);
 assert.deepEqual(p.tiles.journal,{count:24153,missed:2,wrapped:0,complete:false,simulation:false});
 assert.deepEqual(p.tiles.waves.map(x=>x.chunks),[2,26,6]);
 assert.equal(p.tiles.lastMarkerToReleaseUs,2718);
 assert.equal(p.tiles.observedActions.reuse,5);
 assert.deepEqual(p.dred.partial,[['23','48','5','ExecuteIndirect']]);
});
test('a different slot or generation cannot fill a missing tile',()=>{
 for(const field of ['slot','generation','bytes','offset']){
   const t=journal();t.events.find(e=>e.seq===24098)[field]++;
   assert.throws(()=>check(t));
 }
});
test('a missing marker or wrong frame invalidates the observed wave',()=>{
 for (const f of ['started','frame','seq']){
   const t=journal();t.events.find(e=>e.seq===24092)[f]+=20;
   assert.throws(()=>check(t));
 }
});
test('native target slices use 30 FPS; 60 FPS is checked using exact microseconds',()=>{
 const times=Array(2400).fill(25000);
 const a=slices(times,30),b=slices(times,60);
 assert.equal(a.length,7);assert.equal(a[0].met,2400);
 assert(a.every(x=>x.w.bothRatesMet&&x.met===x.w.frames));
 assert(b.every(x=>!x.w.bothRatesMet&&x.met===0));
 assert.throws(()=>slices(times.slice(1),30));
 assert.throws(()=>slices([...times,1],30));
 assert.equal(slices(Array(3600).fill(16667),60)[0].met,0);
});

