import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {assertC56Route,c56Package,c56Arm,c56Engine,c56Source,validateC56,anchorEnv,anchorRequest,profileEngine} from './pilot-quality.mjs';
import {validate} from './water-pilot.mjs';
import {assertReleaseAllowed,assertSafeSubmission} from './water-run.mjs';
import {stage} from './water-stage.mjs';
import {observe} from './lmb-c56obs.mjs';
test('36 runs exactly the 29 control with the observer binary',()=>{
 const control=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-29.json')));
 const manifest=sha(read(join(c56Package,'files.json')));
 const job={...control,balance:c56Arm,sha256:c56Engine,verified:{...control.verified,engine:c56Engine,source:c56Source,manifest}};
 const env={...anchorEnv({data:'d',trace:'t',cache:'c',frames:'f'},{},c56Engine),
   JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
 assert.equal(validateC56(job),true);
 assert.deepEqual(anchorRequest(c56Engine),{...anchorRequest(profileEngine),sha256:c56Engine});
 assertReleaseAllowed('play',c56Engine,'c56obs');
 assertSafeSubmission(env,job);
 validate(c56Arm,job);
 for (const patch of [{balance:'lmb-pad-29'},{fg:true},{rt:'off'},{cap:30},{placedPool:true},{sha256:profileEngine},
  {verified:control.verified},{boundedShift:'new'},{cardTimes:false},{qaPad:false}]) {
    assert.throws(()=>validateC56({...job,...patch}));
    assert.throws(()=>assertSafeSubmission(env,{...job,...patch}));
 }
 assert.throws(()=>assertC56Route(c56Arm,'profile'));
 assert.throws(()=>assertC56Route('lmb-pad-29','c56obs'));
 assert.throws(()=>assertReleaseAllowed('play',c56Engine,'profile'));
});
test('observer leaves existing copy and barrier commands in order',()=>{
 const result=stage(false,'c56obs');
 assert.equal(result.output,c56Source);
 const src=read(join(base,'bench-lmb-profile/crates/larp-gpu/src/list.rs')).toString();
 const actions=s=>s.split('\n').filter(l=>/\.CopyBufferRegion\(|crate::barriers::wait\(|\.ResourceBarrier\(/.test(l));
 assert.deepEqual(actions(observe('list',src)),actions(src));
 assert.throws(()=>observe('list',src.replace('fn copy_owned(','fn drift(')));
});
