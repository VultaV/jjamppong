import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitMinute} from './lmb-scatter-windows.mjs';

test('Intervals on an exact boundary belong to the next bin, ties are stable',()=>{
 const run=splitMinute(Array(3000).fill(20000));
 assert.equal(run.total.low1Count,30);
 assert.equal(run.total.low1Fps,50);
 assert.deepEqual(run.slices.map(x=>x.frames),Array(6).fill(500));
 assert.deepEqual(run.slices.map(x=>x.inFullMinuteTail),[30,0,0,0,0,0]);
 assert.equal(run.within60,0);
 assert.equal(run.over33,0);
});
test('The first crossing is retained whole and long frames have real weight',()=>{
 const values=Array(2400).fill(25000);values[399]=41000;
 const result=splitMinute(values);
 assert.equal(result.over33,1);
 assert.equal(result.total.totalUs,60016000);
 assert.equal(result.slices[0].maxMs,41);
 assert.equal(result.slices[0].frames,400);
 assert.equal(result.slices[1].maxMs,25);
 assert.equal(result.slices[0].low1Fps,Number((4000000/116000).toFixed(6)));
 assert.equal(result.total.low1Fps,Number((24000000/616000).toFixed(6)));
 assert.throws(()=>splitMinute(values.slice(1)));
 assert.throws(()=>splitMinute([...values,10000]));
});
