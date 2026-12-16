import test from 'node:test';
import assert from 'node:assert/strict';
import {location} from './pilot-review.mjs';
import {read} from './vram-package.mjs';
import {join} from 'node:path';
import {hash} from './launch.mjs';
import {verifyIdle,Unsettled} from './idle-scene.mjs';
import {recheck} from './pilot-check.mjs';

test('Movement in trial 4 warrants another observation, never a repeated command',async()=>{
 const {frames}=location('lmb-pad-4');
 const shot=id=>{const file=join(frames,'frame-'+id+'.png');return {id,file,digest:hash(read(file))}};
 const a=shot(1510),b=shot(1530);
 await assert.rejects(verifyIdle(a,b),err=>{
   assert(err instanceof Unsettled);
   assert.match(err.message,/excessive idle motion in torso/);
   assert(recheck(err,'wake',0));
   for(const op of ['player','pan-right','walk','stop'])assert(!recheck(err,op,0));
   assert(!recheck(err,'wake',4));
   assert(!recheck(new Error(err.message),'wake',0));
   return true;
 });
 await assert.rejects(verifyIdle(a,{...b,digest:a.digest}),err=>!recheck(err,'wake',0));
});
