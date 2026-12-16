import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {flightArm,flightEngine,flightPackage,flightSource,profileEngine,profilePackage,byMode,byEngine,
  qobserveEngine,assertObserverRoute,validateFlight,anchorRequest,anchorEnv} from './pilot-quality.mjs';
import {minuteMode} from './pilot-check.mjs';
import {assertReleaseAllowed,assertSafeSubmission} from './water-run.mjs';
import {target,validate} from './water-pilot.mjs';
import {flight40} from './lmb-flight40.mjs';
import {outputs} from './water-stage.mjs';

test('40 does not change queue API invocations or remove original waits',()=>{
 const root=join(base,'bench-lmb-profile'),changes=outputs('flight'),s=outputs('qobserve');
 const hle='crates/larp-hle/src/settings.rs';
 assert.deepEqual(changes[hle],s[hle]);
 for(const file of ['host.rs','residency.rs']){
   const path='crates/larp-gpu/src/'+file;
   const a=read(join(root,path)).toString(),b=changes[path].toString();
   const calls=x=>x.split(/\r?\n/).filter(line=>/\.(?:Signal|Wait|ExecuteCommandLists|EnqueueMakeResident|SetEventOnCompletion)\(|residency::execute\(/.test(line));
   assert.deepEqual(calls(a),calls(b));
   if(file==='host.rs'){
     assert.throws(()=>flight40(a+'\n'));
     assert.equal(b.split('flight40::Info {').length-1,6);
     assert.equal(b.split('flight40::note(self').length,2);
   }
 }
 assert.equal(Object.keys(changes).length,4);
});
test('40 alone may run the recorded flight build, with settings inherited unchanged from 29',()=>{
 assert.equal(flightArm,'lmb-pad-40');assert.equal(target(flightArm).runtime,'D:\\Jjamppong-QA\\play-lmb');
 assert.equal(minuteMode('quality-flight',true,false),'flight');
 assert.throws(()=>minuteMode('quality-flight',false,false));
 assert.throws(()=>assertReleaseAllowed('play',qobserveEngine,'qobserve'));
 for(const m of ['profile','qobserve','native','exact',undefined])assert.throws(()=>assertObserverRoute(flightArm,m));
 for(const n of [20,29,32,38,39,41])assert.throws(()=>assertObserverRoute('lmb-pad-'+n,'flight'));
 assert.deepEqual(byMode('flight'),{mode:'flight',source:flightSource,engine:flightEngine,runtime:flightPackage,stage:'flight'});
 assert.equal(byEngine(flightEngine),byMode('flight'));
 assertObserverRoute(flightArm,'flight');
 assert.throws(()=>assertReleaseAllowed('play',flightEngine,'flight'),/trial 40 stopped/);
 assert.throws(()=>assertReleaseAllowed('play',flightEngine,'profile'));
 assert.throws(()=>assertReleaseAllowed('play',profileEngine,'flight'));
 assertReleaseAllowed('verify',flightEngine,'flight');
 assert.deepEqual(anchorRequest(flightEngine),{...anchorRequest(profileEngine),sha256:flightEngine});
 const control=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-29.json')));
 const files=JSON.parse(read(join(profilePackage,'files.json')));
 const manifest=sha(JSON.stringify({...files,'Jjamppong.exe':flightEngine},null,2)+'\n');
 const req={...control,balance:flightArm,sha256:flightEngine,verified:{...control.verified,engine:flightEngine,source:flightSource,manifest}};
 const paths={data:'d',trace:'t',cache:'c',frames:'f'};
 const env=anchorEnv(paths,{},flightEngine);
 assert.deepEqual(env,{...anchorEnv(paths,{},profileEngine),LARP_FSR_PATH:join(flightPackage,'fsr')});
 const cfg={...env,JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
 assert(validateFlight(req));assertSafeSubmission(cfg,req);validate(flightArm,req);
 for(const patch of [{balance:'lmb-pad-39'},{fg:true},{rt:'off'},{sha256:profileEngine},{cap:30},{verified:control.verified},{memory:{}},{scale:1}]){
    const r={...req,...patch};
    assert.throws(()=>validateFlight(r));
    assert.throws(()=>validate(flightArm,r));
    assert.throws(()=>assertSafeSubmission(cfg,r));
 }
});
