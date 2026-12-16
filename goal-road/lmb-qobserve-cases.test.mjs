import test from 'node:test';
import assert from 'node:assert/strict';
import {original,profile,prepare} from './lmb-qobserve-cases.mjs';
import {relay,incident} from './lmb-qobserve-incident.mjs';
import {read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {join} from 'node:path';

test('39 did not reach the start of the gameplay measurement',()=>{
 const f=incident();
 assert.equal(f.completed,false);
 assert.equal(f.gameplayFps,null);
 assert.equal(f.events.length,1);
 assert.equal(f.memory.betweenFenceSamples,24);
 assert.equal(f.memory.maxGpu3dPct,0);
 assert.equal(f.stalled.values[1],881);
 assert.equal(f.betweenMs,25009);
 assert.equal(f.samples[1].sample.gfx_done,'3544');
 const err=read(join(location(f.trial).run,'play.log.err')).toString();
 for(const e of [err.replace('gfx_done=3544','gfx_done=3543'),err.replace('target=3545','target=3544'),
    err+'\nGPU page fault',err+'\nJjamppong camera minute v1',err.replace('invalid_mask=0','invalid_mask=1')])
   assert.throws(()=>relay(e,f.exit));
 assert.throws(()=>relay(err,{...f.exit,code:0}));
});
test('exactly five offline profiles with a single change each, no runtime promotion',()=>{
 const raw=original(),source=raw.toString('latin1').split('\n');
 const data=prepare();
 assert(!data.applied&&!data.testedInGame);
 assert.equal(data.cases.length,5);
 for(const r of data.cases){
   const result=profile(raw,r.field,r.value).toString('latin1').split('\n');
   assert.equal(result.length,source.length);
   assert.deepEqual(result.filter((l,i)=>l!==source[i]).map(s=>s.trim()),[r.field+' = '+r.value]);
 }
 for(const [field,value] of [['water_quality','high'],['volumetrics_quality','medium'],['frame_generation','2x'],['reflection_quality','ultra'],['rt_directional_shadows','low'],['__proto__','high']])
   assert.throws(()=>profile(raw,field,value));
 assert.throws(()=>profile(Buffer.concat([raw,Buffer.from('\n')]),'bvh_quality','ultra'));
});
