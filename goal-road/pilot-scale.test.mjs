import test from 'node:test';
import assert from 'node:assert/strict';
import {calibration} from './pilot-scale.mjs';
test('Small movements lost at 1/8 scale have the correct sign across both finer measurements',async()=>{
 const rows=await calibration();
 assert.equal(rows.length,12);
 for(const row of rows){
   assert.equal(row.idle.direction,'still');
   assert.equal(row.valid,row.divisor!==8);
   assert.equal(Math.sign(row.action.medianY4kPx),row.seq%2?1:-1);
   assert(Math.abs(row.action.medianY4kPx)>=10&&Math.abs(row.action.medianY4kPx)<=18);
 }
});
