import test from 'node:test';
import assert from 'node:assert/strict';
import {anchorEngine,anchorRequest,anchorEnv,nativeSource,nativeEngine,isMinute,isQuality,isNativeMinute,byMode} from './pilot-quality.mjs';
import {assertSafeSubmission,pack} from './water-run.mjs';
import {outputs} from './water-stage.mjs';
const paths={data:'d',cache:'c',frames:'f',trace:'t'};
const mode='native';
test('native minute preserves renderer bytes and reinstates the capacity guard',()=>{
 const changes=outputs('native-minute');
 assert.equal(Object.keys(changes).length,6);
 assert(!Object.keys(changes).some(p=>p.startsWith('crates/larp-gpu/')));
 assert.match(changes['crates/larp-hle/src/modules/gameinput/bench.rs'].toString(),/-4k30-lmb-\{arm\}/);
 assert.equal(byMode(mode).source,nativeSource);
 assert(isMinute(nativeEngine)&&!isQuality(nativeEngine)&&isNativeMinute(nativeEngine));
 assert(isMinute(anchorEngine)&&isQuality(anchorEngine)&&!isNativeMinute(anchorEngine));
 assert.throws(()=>pack(false,true,true,mode));
 assert.throws(()=>pack(false,true,false,'anchor'));
});
test('native guard and full detail survive parent env and reject mixed flags',()=>{
 const parent={larp_fsr_path:'foo',LARP_UPSCALER_SCALE:'0.666',LARP_UPSCALER:'fsr',LARP_TEXTURE_DETAIL:'low',
    VICTORY_OLD:'1',JJAM_RT_ANCHOR:'observe',JJAM_LMB_HOST_MAP:'mix16',LARP_GPU_TIMING:'0',LARP_CAPTURE_WORLD:'1'};
 const e={...anchorEnv(paths,parent,nativeEngine),JJAM_QA_MINUTE:'1',JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457'};
 const req=anchorRequest(nativeEngine);
 assertSafeSubmission(e,req);
 for(const bad of [{LARP_TEXTURE_DETAIL:'low'},{LARP_ULTRAWIDE:'0'},{LARP_GPU_TIMING:'0'},{LARP_UPSCALER_SCALE:'1'},
    {LARP_FRAME_RATE:'60'},{LARP_FRAME_GENERATION:'auto'},{LARP_RT:'off'},{LARP_SEND_AS_PREPARED:'live'},
    {LARP_FSR_PATH:'u'},{larp_fsr_path:'u'},{JJAM_TILE_LOG:'0'},{LARP_CAPTURE_FRAMES:'1'},{JJAM_QA_MINUTE:'0'}])
    assert.throws(()=>assertSafeSubmission({...e,...bad},req));
 for(const bad of [{anchorMode:'Observe'},{cardTimes:true},{requiredPages:8192},{cap:60},{mode:'quality'},{cardSnapshot:true}])
    assert.throws(()=>assertSafeSubmission(e,{...req,...bad}));
});
