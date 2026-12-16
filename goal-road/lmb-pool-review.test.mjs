import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {sustained,incident} from './lmb-pool-review.mjs';
import {rejectFailedPool,poolArm} from './lmb-pool-arm.mjs';
import {captureMinute} from './water-pilot.mjs';
import {cycle} from './pilot-check.mjs';

test('failed placed-pool run stays reviewable, not resumable',async()=>{
 assert.throws(()=>rejectFailedPool(poolArm),/retired/);
 for(const id of ['lmb-pad-29','lmb-pad-35'])rejectFailedPool(id);
 await assert.rejects(cycle('resume',poolArm),/retired/);
 await assert.rejects(captureMinute(poolArm,{}),/retired/);
 const r=await incident();
 assert.deepEqual(r,JSON.parse(read(join(base,'reports/vram/lmb-profile/pool-34-incident.json'))));
 const w=r.window;
 assert.deepEqual([w.coverage.length,w.frames,w.over100,w.intervalUs],[4,305,305,40164208]);
 assert.equal(w.last-w.first+1,w.frames);
 const log=read(join(location(poolArm).run,'play.log.err')).toString();
 const line=log.split('\n').find(l=>l.includes('water interval v1 through='+w.coverage[1].through+' '));
 assert(line);
 for(const changed of ['',line.replace(/over100=\d+/,'over100=0'),line.replace(/frames=\d+/,'frames=10000')]){
   assert.throws(()=>sustained(log.replace(line,changed)));
 }
 assert.throws(()=>sustained(log.replace('QA released seq=2','removed')));
});
