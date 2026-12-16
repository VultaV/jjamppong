import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {validate} from './water-pilot.mjs';
import {assertSafeSubmission} from './water-run.mjs';
import {minuteMode} from './pilot-check.mjs';
import {stage} from './water-stage.mjs';
import {counts,recovery} from './lmb-refit-review.mjs';
import {scratchEngine,scratchSource,scratchArm,scratchPackage,refitArm,refitEngine,refitPackage,
  validateRefit,anchorEnv,assertObserverRoute} from './pilot-quality.mjs';

test('only trial 46 can opt into the bounded scratch path',()=>{
 const prior=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-45.json')));
 const files=JSON.parse(read(join(refitPackage,'files.json')));
 const manifest=sha(JSON.stringify({...files,'Jjamppong.exe':scratchEngine},null,2)+'\n');
 const req={...prior,balance:scratchArm,sha256:scratchEngine,memory:{...prior.memory,JJAM_RT_REFIT_SCRATCH:'1'},
    verified:{...prior.verified,source:scratchSource,engine:scratchEngine,manifest}};
 const paths={data:'d',trace:'t',cache:'c',frames:'f'};
 const env=anchorEnv(paths,{},scratchEngine);
 const cfg={...env,JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
 assert.deepEqual(env,{...anchorEnv(paths,{},refitEngine),LARP_FSR_PATH:join(scratchPackage,'fsr'),JJAM_RT_REFIT_SCRATCH:'1'});
 assert(validateRefit(req));
 assertSafeSubmission(cfg,req);validate(scratchArm,req);
 assert.equal(minuteMode('quality-refit46-prepared',true,false),'refit46');
 assert.throws(()=>assertObserverRoute(refitArm,'refit46'));
 assert.throws(()=>assertObserverRoute(scratchArm,'refit45'));
 for(const key of ['JJAM_RT_REFIT_SCRATCH','JJAM_RT_REFIT_READY']){
    assert.throws(()=>assertSafeSubmission({...cfg,[key]:'0'},req));
    assert.throws(()=>assertSafeSubmission(cfg,{...req,memory:{...req.memory,[key]:'0'}}));
 }
 const s=stage(false,'refit46');
 assert.equal(s.origin,prior.verified.source);assert.equal(s.output,scratchSource);
 assert.deepEqual(s.changed.map(r=>r.path),['crates/larp-gpu/src/rt.rs']);
});

test('diagnostics do not infer scratch success from aggregate refusal totals',()=>{
 const stamp='2026-12-16T01:53:00.000Z';
 const line=stamp+'  INFO larp_gpu::rt: Jjamppong RT refit scratch v1 short=7 missing=1 unowned=0 unaligned=0 invalid=1 placement=1 limit=0 allocation=0 address=0 claim=0 raced=1 other=0 buffers=2 bytes=1024 emitted=4';
 const r=recovery(line,[{utc:stamp}]);
 assert.equal(r.last.emitted,4);assert.equal(r.unresolved,3);assert.equal(r.unaccounted,0);
 assert.throws(()=>recovery(line,[]));
 assert.throws(()=>recovery(line.replace('short=7','short='),[{utc:stamp}]));
 assert.throws(()=>recovery(line+'\n'+line.replace('short=7','short=4'),[{utc:stamp},{utc:stamp}]));
 assert.throws(()=>counts(line,[234]));
});
