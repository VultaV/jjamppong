import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
export const maskArm='lmb-pad-37';
export function validateMask(req){
 if(req.balance!==maskArm){
   assert(!('maskCut' in req),'mask adjustment only for 37');
   return false;
 }
 const control=read(join(base,'reports/vram/lmb-pilot/input-pad-29.json'));
 assert.equal(sha(control),'84c3f55bb6148b2c8ef354a4aba572b0a0d8503491b7134078662b7dd2d0ae89');
 const receipt=sha(read(join(base,'reports/vram/lmb-profile/pack-37.json')));
 assert.equal(receipt,'13af09dbfaabc8c331c3a9a3441728e8d2be33ec101699d0a6544604d9754e19');
 assert.deepEqual(req,{...JSON.parse(control),balance:maskArm,maskCut:receipt},'37 must change only the mask shader');
 return true;
}
