import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
export const materialArm='lmb-pad-38';
export function validateMaterial(req){
 if(req.balance!==materialArm){
   assert(!('materialLookup' in req),'material adjustment only for 38');
   return false;
 }
 const control=read(join(base,'reports/vram/lmb-pilot/input-pad-29.json'));
 assert.equal(sha(control),'84c3f55bb6148b2c8ef354a4aba572b0a0d8503491b7134078662b7dd2d0ae89');
 const receipt=sha(read(join(base,'reports/vram/lmb-profile/pack-38.json')));
 assert.equal(receipt,'100b838af253067f57525d7eb2d52c9099935c25f4ecd09f1bf8935742b7f483');
 assert.deepEqual(req,{...JSON.parse(control),balance:materialArm,materialLookup:receipt},'38 must change only the two material shaders');
 return true;
}
