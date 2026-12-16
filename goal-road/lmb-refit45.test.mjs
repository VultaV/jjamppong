import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {validate} from './water-pilot.mjs';
import {assertSafeSubmission,assertReleaseAllowed} from './water-run.mjs';
import {minuteMode} from './pilot-check.mjs';
import {stage} from './water-stage.mjs';
import {refitEngine,refitSource,refitArm,refitPackage,validateRefit,assertObserverRoute,
  anchorRequest,anchorEnv,tripleEngine,triplePackage} from './pilot-quality.mjs';

const prior=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-43.json')));
const files=JSON.parse(read(join(triplePackage,'files.json')));
const manifest=sha(JSON.stringify({...files,'Jjamppong.exe':refitEngine},null,2)+'\n');
const req={...prior,balance:refitArm,sha256:refitEngine,memory:{...prior.memory,JJAM_RT_REFIT_READY:'1'},
  verified:{...prior.verified,engine:refitEngine,source:refitSource,manifest}};
const paths={data:'d',trace:'t',cache:'c',frames:'f'};
const env=anchorEnv(paths,{},refitEngine);
const cfg={...env,JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};

test('refit only changes RT ownership and recording lookup, no heap or storage changes',()=>{
 const s=stage(false,'refit45');
 assert.equal(s.output,refitSource);
 assert.equal(s.origin,prior.verified.source);
 assert.deepEqual(s.changed.map(r=>r.path),['crates/larp-gpu/src/rt.rs','crates/larp-gpu/src/list.rs']);
 assert.equal(s.count,1008);
 assert.equal(minuteMode('quality-refit45-prepared',true,false),'refit45');
 assertReleaseAllowed('play',refitEngine,'refit45');
 assertObserverRoute(refitArm,'refit45');
 for(const trial of ['lmb-pad-43','lmb-pad-44','lmb-pad-46'])assert.throws(()=>assertObserverRoute(trial,'refit45'));
 for(const m of ['triple','profile','native',undefined])assert.throws(()=>assertObserverRoute(refitArm,m));
});

test('preserves 43 startup fixture and adds a single explicit opt-in',()=>{
 const raw=anchorRequest(tripleEngine);
 assert.deepEqual(anchorRequest(refitEngine),{...raw,sha256:refitEngine,memory:{...raw.memory,JJAM_RT_REFIT_READY:'1'}});
 assert.deepEqual(env,{...anchorEnv(paths,{},tripleEngine),LARP_FSR_PATH:join(refitPackage,'fsr'),JJAM_RT_REFIT_READY:'1'});
 assert(validateRefit(req));assertSafeSubmission(cfg,req);validate(refitArm,req);
 for(const patch of [{balance:'lmb-pad-43'},{sha256:tripleEngine},{reflectionIni:'bad'},{memory:prior.memory},
    {rt:'off'},{cap:30},{fg:true},{scale:0.5},{verified:prior.verified}]){
   const other={...req,...patch};
   assert.throws(()=>validateRefit(other));
   assert.throws(()=>assertSafeSubmission(cfg,other));
   assert.throws(()=>validate(other.balance,other));
 }
 for(const patch of [{JJAM_RT_REFIT_READY:'0'},{jjam_rt_refit_ready:'1'},{JJAM_RT_POOL_MB:'32'},{LARP_NO_MODS:'0'}])
   assert.throws(()=>assertSafeSubmission({...cfg,...patch},req));
});
