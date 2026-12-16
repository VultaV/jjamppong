import test from 'node:test';
import {quality44Request,quality44Arm,quality44Bytes,quality44Fields} from './lmb-quality44.mjs';
import {reflectionRequest,reflectionArm} from './lmb-reflection43.mjs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {tripleArm,tripleEngine,triplePackage,tripleSource,profileEngine,profilePackage,byMode,byEngine,
  qobserveEngine,assertObserverRoute,validateTriple,anchorRequest,anchorEnv} from './pilot-quality.mjs';
import {minuteMode} from './pilot-check.mjs';
import {assertReleaseAllowed,assertSafeSubmission} from './water-run.mjs';
import {target,validate} from './water-pilot.mjs';

import {outputs} from './water-stage.mjs';

test('44 applies only five explicit startup settings and preserves every other byte',()=>{
 const raw=read(join(base,'play-lmb/tests/pad-29/data/7952987A/settings.ini'));
 const bytes=quality44Bytes(raw);
 const lines=raw.toString('latin1').split('\n');
 const differing=bytes.toString('latin1').split('\n').flatMap((s,i)=>s===lines[i]?[]:[s.trim()]);
 assert.deepEqual(differing.sort(),Object.entries(quality44Fields).map(([key,v])=>key+' = '+v).sort());
 assert.throws(()=>quality44Bytes(bytes));
 assert.throws(()=>quality44Bytes(Buffer.concat([raw,Buffer.from('\\n')])));
 assert.throws(()=>quality44Bytes(Buffer.from(raw.toString('latin1').replace('[untested]','[other]'),'latin1')));
});

test('triple changes one source file and keeps the wait and present sequence',()=>{
 const h='crates/larp-gpu/src/host.rs',changes=outputs('triple');
 assert.deepEqual(Object.keys(changes),[h]);
 const prev=outputs('flight')[h].toString(),next=changes[h].toString();
 const calls=s=>s.split(/\r?\n/).filter(l=>/\.(?:Signal|Wait|ExecuteCommandLists|Present|GetCurrentBackBufferIndex|ResizeBuffers|SetEventOnCompletion)\(|residency::execute\(/.test(l));
 assert.deepEqual(calls(next),calls(prev));
 assert(next.includes('kind: if own { 7 } else { flight40::TAIL }'));
 assert(next.includes('Jjamppong LMB buffer v1 requested='));
 assert(next.includes('active.BufferCount'));
 assert(next.includes('if !xe && requested == 0 { 3 } else { BUFFERS }'));
});
test('41 and 42 keep the control, 43 and 44 have distinct pinned startup profiles',()=>{
 assert.equal(tripleArm,'lmb-pad-41');assert.equal(target(tripleArm).runtime,'D:\\Jjamppong-QA\\play-lmb');
 assert.equal(minuteMode('quality-triple',true,false),'triple');
 assert.throws(()=>minuteMode('quality-triple',false,false));
 assert.throws(()=>assertReleaseAllowed('play',qobserveEngine,'qobserve'));
 for(const m of ['profile','qobserve','native','exact',undefined])assert.throws(()=>assertObserverRoute(tripleArm,m));
 for(const n of [20,29,32,38,39,40,45])assert.throws(()=>assertObserverRoute('lmb-pad-'+n,'triple'));
 assert.deepEqual(byMode('triple'),{mode:'triple',source:tripleSource,engine:tripleEngine,runtime:triplePackage,stage:'triple'});
 assert.equal(byEngine(tripleEngine),byMode('triple'));
 assertObserverRoute(tripleArm,'triple');
 assertReleaseAllowed('play',tripleEngine,'triple');
 assert.throws(()=>assertReleaseAllowed('play',tripleEngine,'profile'));
 assert.throws(()=>assertReleaseAllowed('play',profileEngine,'triple'));
 assertReleaseAllowed('verify',tripleEngine,'triple');
 assert.deepEqual(anchorRequest(tripleEngine),{...anchorRequest(profileEngine),sha256:tripleEngine});
 const control=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-29.json')));
 const files=JSON.parse(read(join(profilePackage,'files.json')));
 const manifest=sha(JSON.stringify({...files,'Jjamppong.exe':tripleEngine},null,2)+'\n');
 const req={...control,balance:tripleArm,sha256:tripleEngine,verified:{...control.verified,engine:tripleEngine,source:tripleSource,manifest}};
 const paths={data:'d',trace:'t',cache:'c',frames:'f'};
 const env=anchorEnv(paths,{},tripleEngine);
 assert.deepEqual(env,{...anchorEnv(paths,{},profileEngine),LARP_FSR_PATH:join(triplePackage,'fsr')});
 const cfg={...env,JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
 const second={...req,balance:'lmb-pad-42'};
 const trial43={...second,balance:reflectionArm,...reflectionRequest};
 assert(validateTriple(trial43));assertSafeSubmission(cfg,trial43);validate(reflectionArm,trial43);
 for(const patch of [{balance:'lmb-pad-42'},{reflectionIni:'x'},{inputSha256:second.inputSha256},{fullDigest:second.fullDigest},{fg:true},{rt:'off'},{cap:30}]){
   const bad={...trial43,...patch};
   assert.throws(()=>validateTriple(bad));
   assert.throws(()=>assertSafeSubmission(cfg,bad));
   assert.throws(()=>validate(bad.balance,bad));
 }
 assert.throws(()=>validateTriple({...second,balance:reflectionArm}));
 const trial44={...second,balance:quality44Arm,...quality44Request};
 assert(validateTriple(trial44));assertSafeSubmission(cfg,trial44);validate(quality44Arm,trial44);
 for(const patch of [{balance:reflectionArm},{reflectionIni:trial43.reflectionIni},{qualityIni:trial43.reflectionIni},{inputSha256:trial43.inputSha256},{fullDigest:second.fullDigest},{fg:true},{rt:'off'},{cap:30}]){
   const bad={...trial44,...patch};
   assert.throws(()=>validateTriple(bad));
   assert.throws(()=>assertSafeSubmission(cfg,bad));
   assert.throws(()=>validate(bad.balance,bad));
 }
 assert(validateTriple(second));
 assertSafeSubmission(cfg,second);validate(second.balance,second);
 assert.throws(()=>validateTriple({...second,cap:30}));
 assert.throws(()=>validateTriple({...second,sha256:profileEngine}));
 assert(validateTriple(req));assertSafeSubmission(cfg,req);validate(tripleArm,req);
 for(const patch of [{balance:'lmb-pad-39'},{fg:true},{rt:'off'},{sha256:profileEngine},{cap:30},{verified:control.verified},{memory:{}},{scale:1}]){
    const r={...req,...patch};
    assert.throws(()=>validateTriple(r));
    assert.throws(()=>validate(tripleArm,r));
    assert.throws(()=>assertSafeSubmission(cfg,r));
 }
});
