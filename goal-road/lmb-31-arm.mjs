import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
export const arm31='lmb-pad-31';
export function validate31(req){
 if(req.balance!==arm31){
   assert(!('waterSlice' in req),'water slice correction reserved for trial 31');
   return false;
 }
 const control=read(join(base,'reports/vram/lmb-pilot/input-pad-29.json'));
 assert.equal(sha(control),'84c3f55bb6148b2c8ef354a4aba572b0a0d8503491b7134078662b7dd2d0ae89');
 const receipt=sha(read(join(base,'reports/vram/lmb-profile/pack-31.json')));
 assert.equal(receipt,'cb9e0b479343a9f2ba059ff34373174924d424c22fca8d64a353608484bf2a51');
 assert.deepEqual(req,{...JSON.parse(control),balance:arm31,waterSlice:receipt},'31 must change only the water classification');
 return true;
}

