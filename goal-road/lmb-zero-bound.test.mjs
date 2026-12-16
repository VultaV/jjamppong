import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {base} from './vram-package.mjs';
import {playerHash} from './launch.mjs';
import {anchorEnv,anchorRequest,anchorEngine,profileEngine,profileSource} from './pilot-quality.mjs';
import {assertSafeSubmission} from './water-run.mjs';

const paths={data:'d',trace:'t',cache:'c',frames:'f'};
const qa={JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const folder=join(base,'variants','fixture-22');
const receipt='ac'.repeat(32);
const original={...anchorEnv(paths,{larp_shader_replace:folder},profileEngine),...qa};
const modified={...original,LARP_SHADER_REPLACE:folder};
const job={...anchorRequest(profileEngine),balance:'lmb-pad-21',qaPad:true,isolatedPad:true,
  waterReport:true,parkedFixture:'v457',playerHash,lmbReport:true,
  verified:{engine:profileEngine,source:profileSource}};
const arm22={...job,balance:'lmb-pad-22'};

test('bound shader package is confined to profile 23, without reusable 22 certification',()=>{
 const expected=join(base,'variants','lmb-zero-23');
 const request={...job,balance:'lmb-pad-23',zeroProduct:'34e2234600a123a055289bce4b27a72d8301a8af45326c28b2c882c74d3977fa'};
 const env={...original,LARP_SHADER_REPLACE:expected};
 assertSafeSubmission(env,request);
 assert.throws(()=>assertSafeSubmission(original,request));
 assert.throws(()=>assertSafeSubmission(modified,request));
 assert.throws(()=>assertSafeSubmission(env,{...request,zeroProduct:'7cf98cc60871dfa89d7bdc323651dae173a7cc53d44cc31ac4bf88f278ffcef9'}));
 assert.throws(()=>assertSafeSubmission(env,{...request,balance:'lmb-pad-22'}));
});
