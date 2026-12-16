import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
export const arm33='lmb-pad-33';
export function validate33(req){
 if(req.balance!==arm33){
   assert(!('waveShadow' in req),'wave shadow reserved for trial 33');
   return false;
 }
 const control=read(join(base,'reports/vram/lmb-pilot/input-pad-29.json'));
 assert.equal(sha(control),'84c3f55bb6148b2c8ef354a4aba572b0a0d8503491b7134078662b7dd2d0ae89');
 const receipt=sha(read(join(base,'reports/vram/lmb-profile/pack-33.json')));
 assert.equal(receipt,'f3cd6d98a3f6a19145c88b9c364c40a33cd0fde06abd0dcdf065d7496da90c49');
 assert.deepEqual(req,{...JSON.parse(control),balance:arm33,waveShadow:receipt},'33 must change only the guarded shadow reduction');
 return true;
}
