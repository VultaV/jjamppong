import test from 'node:test';
import assert from 'node:assert/strict';
import {shift} from './camera-shift.mjs';
const pixels=new Uint8Array(480*270);
let r=501;
test('Vertical displacement has its own scale and direction',()=>{
 for(const y of [-8,12]){
   const b=pixels.map((_,i)=>pixels[(i-480*y+pixels.length)%pixels.length]);
   const d=shift(pixels,b,'y');
   assert.equal(d.direction,y<0?'up':'down');assert.equal(d.medianY4kPx,y*8);
   assert(!Object.hasOwn(d,'medianX4kPx'));
 }
 assert.throws(()=>shift(pixels,pixels,'z'));
});
for(let i=0;i<pixels.length;i++){r=(Math.imul(r,1664525)+1013904223)>>>0;pixels[i]=r>>>24}
test('Static, textureless and small localized change do not read as panning',()=>{
 assert.equal(shift(pixels,pixels).direction,'still');
 assert.equal(shift(new Uint8Array(pixels.length),pixels).direction,'uncertain');
 const b=pixels.slice();b.fill(0,480*104,480*137);
 assert.equal(shift(pixels,b).direction,'still');
});
test('Consistent horizontal drift has the measured sign and scale',()=>{
 for(const x of [-31,17]){
   const b=pixels.map((_,i)=>pixels[(i-x+pixels.length)%pixels.length]);
   const out=shift(pixels,b);
   assert.equal(out.direction,x<0?'left':'right');assert.equal(out.medianX4kPx,x*8);
 }
});
