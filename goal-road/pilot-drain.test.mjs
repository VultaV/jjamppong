import test from 'node:test';
import assert from 'node:assert/strict';
import {drained} from './pilot-check.mjs';
import {location} from './pilot-review.mjs';
import {join} from 'node:path';
import {read} from './vram-package.mjs';

test('wait for interval and water coverage after release, independent of order',()=>{
 const release='released seq=7 frame=2200 interrupted=false';
 const ok=' INFO larp_hle::modules::gameinput::bench: Jjamppong QA '+release+'\n';
 const sample=' INFO larp_gpu::water_interval: Jjamppong water interval v1 through=2200 elapsed_us=10000000 frames=261 max_us=40312 over100=0 timed=true present_us=8500000\n';
 const drain=' INFO larp_gpu::water_report: Jjamppong water batch v1 at=2201 keys=5 dropped=0\n';
 assert(drained(ok+sample+drain,release));
 assert(drained(ok+drain+sample,release));
 for(const s of [sample+drain,ok+sample,ok+drain,ok+drain+sample.slice(0,-1),
   ok+drain+sample.replace('2200','2199'),ok+sample+drain.replace('2201','2200'),
   ok+sample+drain.replace('dropped=0','dropped=1')])assert(!drained(s,release));
 assert.throws(()=>drained(ok+sample+drain+'GPU page fault\n',release));
 assert.throws(()=>drained(ok+drain+sample,release.replace('seq=7','seq=6')));
});
test('30th run had the release and batch but lacks the final independent interval',()=>{
 const {run,folder}=location('lmb-pad-30');
 const {release}=JSON.parse(read(join(folder,'minute-pad-30.json')));
 const log=read(join(run,'play.log.err')).toString().split('Jjamppong QA stopped')[0];
 assert.match(log,/released seq=7 frame=4136 interrupted=false/);
 assert(!drained(log,release));
});

