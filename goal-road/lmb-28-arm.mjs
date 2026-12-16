// Hold all render, save and executable choices at trial 21 while testing heap uploads.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {profileEngine,profileSource} from './pilot-quality.mjs';
import {sha} from './shadow-local.mjs';

export const arm28='lmb-pad-28';
export function validate28(req){
 if(req.balance!==arm28){
   assert(!('heapScatter' in req),'heap scatter reserved for trial 28');
   return false;
 }
 assert(req.sha256===profileEngine&&req.verified?.engine===profileEngine&&req.verified.source===profileSource,
   'trial 28 requires the pinned profile build');
 const control=read(join(base,'reports/vram/lmb-pilot/input-pad-21.json'));
 assert.equal(sha(control),'f69a3ac7712651fd4257f7ef2d884fec085f8c17fac87a1ee411fac401f5cde9');
 assert.deepEqual(req,{...JSON.parse(control),balance:arm28,heapScatter:true},'trial 28 differs from the heap scatter recipe');
 return true;
}
