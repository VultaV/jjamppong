import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
export const shiftArm='lmb-pad-35';
export function validateShift(req){
 if(req.balance!==shiftArm){
   assert(!('boundedShift' in req),'shift adjustment only for 35');
   return false;
 }
 const control=read(join(base,'reports/vram/lmb-pilot/input-pad-29.json'));
 assert.equal(sha(control),'84c3f55bb6148b2c8ef354a4aba572b0a0d8503491b7134078662b7dd2d0ae89');
 const receipt=sha(read(join(base,'reports/vram/lmb-profile/pack-35.json')));
 assert.equal(receipt,'cff43c0c37536c2b5cfef60009173c26cd727bcdc3756c11ad5d42066cae7453');
 assert.deepEqual(req,{...JSON.parse(control),balance:shiftArm,boundedShift:receipt},'35 must change only the three validated shaders');
 return true;
}
