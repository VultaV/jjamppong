import test from 'node:test';
import assert from 'node:assert/strict';
import {offsetCounts,compareSet} from './bogdy-drift.mjs';
function grid(){
 return Array.from({length:12},(_,i)=>({row:Math.floor(i/4),column:i%4,geometry:{
   best:{dx:i<10?1:0,dy:0,similarity:0.95}}}));
}
test('preserve signed shifts and separate absent texture and clipped optima',()=>{
 const regions=grid();
 assert.deepEqual(offsetCounts(regions),{bins:{'1,0':10,'0,0':2},boundary:0,invalid:0});
 regions[10].geometry.best.similarity=null;
 regions[11].geometry.best={dx:-4,dy:1,similarity:0.9};
 assert.deepEqual(offsetCounts(regions),{bins:{'1,0':10,'-4,1':1},boundary:1,invalid:1});
});
test('each output region must appear exactly once within the measured search radius',()=>{
 const regions=grid();
 assert.throws(()=>offsetCounts(regions.slice(0,11)));
 assert.throws(()=>offsetCounts([...regions.slice(1),regions[1]]));
 regions[0].geometry.best.dx=5;
 assert.throws(()=>offsetCounts(regions));
});
test('reject backwards, repeated or nonnumeric trials before loading frames',async()=>{
 for(const ns of [['43'],['45','43'],['45','45'],['+45','46'],['../43','46']])
   await assert.rejects(compareSet(ns),assert.AssertionError);
});
