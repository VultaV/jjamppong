import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {validate31} from './lmb-31-arm.mjs';
import {waterPackage} from './lmb-water-pack.mjs';
import {anchorEnv,profileEngine} from './pilot-quality.mjs';
import {assertSafeSubmission} from './water-run.mjs';
test('only the certified tile shader can change on the same FSR route',()=>{
 const {folder,receipt}=waterPackage();
 const control=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-29.json')));
 const job={...control,balance:'lmb-pad-31',waterSlice:receipt};
 const env={...anchorEnv({data:'d',trace:'t',cache:'c',frames:'f'},{},profileEngine),
   LARP_SHADER_REPLACE:folder,JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
 assert.equal(validate31(job),true);
 assertSafeSubmission(env,job);
 assert.equal(validate31(control),false);
 for(const change of [{balance:'lmb-pad-29'},{waterSlice:'f'.repeat(64)},{fg:true},{rt:'off'},{heatHaze:true},
   {quadReuse:'x'},{sharedHit:'x'},{zeroProduct:'x'},{heapScatter:true},{mode:'off'},{rtPace:true}])
    assert.throws(()=>assertSafeSubmission(env,{...job,...change}));
 for(const change of [{LARP_SHADER_REPLACE:join(base,'variants/cone')},{LARP_SHADER_REPLACE:join(base,'variants/lmb-hit-26')},
    {larp_shader_replace:folder},{LARP_SEND_AS_PREPARED:'1'},{LARP_HEAP_SCATTER:'1'}])
    assert.throws(()=>assertSafeSubmission({...env,...change},job));
});

