import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {stage} from './water-stage.mjs';
import {decodeTiles,correlate} from './pilot-tile-log.mjs';

function journal(rows){
 const p='2026-12-15T12:00:00.000Z ERROR larp_gpu::tile_log: Jjamppong tile v1 ';
 return p+'start count='+rows.length+' wrapped=0 missed=0\n'+p+'rows='+JSON.stringify(rows)+'\n'+p+'end count='+rows.length+'\n';
}
const rows=[
 [1,100,10,120,114,1,34,1,65536,65536,55,3,1],
 [2,200,10,120,114,2,34,1,65536,65536,55,3,1],
 [3,210,10,120,114,10,0,0,0,0,0,0,0],
 [4,230,10,120,114,14,34,15,43,8192,55,3,1],
 [5,300,11,124,119,7,34,1,65536,65536,55,3,1],
 [6,305,11,124,119,11,0,0,0,0,0,0,0],
 [7,350,11,133,125,8,34,1,65536,65536,0,0,0],
 [8,350,11,133,125,9,34,0,0,4194304,0,0,0],
 [9,370,11,136,125,1,38,1,65536,65536,70,4,0]];
test('a reused pool slot and the same RT build number are not the faulting heap',()=>{
 const a=correlate(journal(rows),34);
 assert.deepEqual(a.selected.map(e=>e.action),['take','mapPlan','deadNull','returning','release']);
 assert.equal(a.conflicts[0].build,34);
 assert.equal(a.conflicts[0].reader,43);
 assert.equal(correlate(journal(rows),38).selected.length,1);
 assert.equal(correlate(journal(rows),38).conflicts.length,0);
 assert.equal(decodeTiles(journal(rows)).events.length,9);
});
test('a missing journal is unknown, malformed or incomplete journals do not pass',()=>{
 const file=join(base,'reports/vram/lmb-qs/failure-12/play.log.err');
 assert.deepEqual(correlate(read(file).toString(),34),{available:false,reason:'not_recorded'});
 assert.deepEqual(decodeTiles('Jjamppong tile v1 unavailable\n'),{available:false,reason:'busy'});
 const s=journal(rows);
 for(const bad of [s+s,s.slice(0,-2),s.replace('missed=0','missed=-1'),s.replace('[1,100','[2,100'),
   s.replace('120,114','120,122'),s.replace(',65536,',',17,'),s.replace(',14,34,',',24,34,')])
   assert.throws(()=>decodeTiles(bad));
});
test('the CPU-checked source preserves whole submissions and the existing instance shader',()=>{
 const stages=['guard-quality','tiles-quality','tiles-check','minute-quality'].map(m=>stage(false,m));
 for(let i=1;i<stages.length;i++)assert.equal(stages[i].origin,stages[i-1].output);
 for(const file of [name=>join(base,'reports/vram/lmb-'+name,'INSTANCES.hlsl'),
   name=>join(base,'bench-lmb-'+name,'crates/larp-gpu/src/host/sendprep.rs')]){
   assert.deepEqual(read(file('guard')),read(file('minute')));
 }
});
