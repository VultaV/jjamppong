import test from 'node:test';
import assert from 'node:assert/strict';
import {paired} from './lmb-pairs-window.mjs';
const ids=['a','b'];
const data=(frames,hz,k,other)=>({frames,graphics:{hz,compute:2*k+other,
 entries:[...ids.map(hash=>({hash,ticks:k,stage:'compute'})),{hash:'a',stage:'pixel',ticks:600}]}});
test('pair task costs weight by frames, exclude draws and account for timestamp frequency',()=>{
 const r=paired([data(10,1000,5,20),data(30,2000,60,60)],ids);
 assert.deepEqual(r,{frames:40,ms:1.75,medianMs:1.5,minMs:1,maxMs:2,otherMs:1.25,relativePct:140,series:[1,2]});
});
test('pair times require both measured targets and enough residual compute time',()=>{
 const bad=data(10,1000,5,20);
 bad.graphics.entries[0].hash='b';
 assert.throws(()=>paired([bad],ids));
 assert.throws(()=>paired([data(30,1000,10,0)],ids));
 assert.throws(()=>paired([data(30,1000,10,200)],['a','z']));
 assert.throws(()=>paired([],ids));
});
