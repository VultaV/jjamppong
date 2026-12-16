// Deliberately no QA drive or camera for these profiles. Rendering controls only.
import assert from 'node:assert/strict';
import {profile,options} from './launch.mjs';
import {digest} from './prepare60.mjs';
import {resolve,join} from 'node:path';
const base=resolve(import.meta.dirname,'../play-off');
export const modes=['taau','timing','local-low'];
export function configure(mode,exe) {
  assert(modes.includes(mode));assert.match(exe,/^[0-9A-F]{64}$/);
  const off=mode==='taau', card=!off;
  const req=profile('road',digest);
  return {...req,mode:off?'off':'quality',scale:off?null:2/3,profile:off?'4k30':'4k60',
    cap:off?30:60,qaPad:false,qaDrive:false,sha256:exe,balance:mode,
    rtShadows:{...req.rtShadows,local:mode==='local-low'?'low':'high'},
    offDiag:true,titleScale:off?'1/1':'default',cardTimes:card,thinTraceMs:0};
}
export function environment(parent,mode,exe,paths) {
  const req=configure(mode,exe),ref=profile('road',digest);
  const opts=options(ref,paths);
  for(const k of ['LARP_FSR_PATH','LARP_UPSCALER_SCALE','JJAM_QA_PAD','JJAM_QA_DRIVE'])delete opts[k];
  if(req.mode==='quality'){
    opts.LARP_FSR_PATH=join(base,'fsr');opts.LARP_UPSCALER_SCALE=String(req.scale);
  }
  const clean=Object.fromEntries(Object.entries(parent).filter(([k])=>!/^(LARP_|VODKA_|JJAM_|VKD3D_)/i.test(k)));
  const env={...clean,...opts,LARP_THIN_TRACE_MS:'0',JJAM_OFF_DIAG:'1',
    LARP_UPSCALER:req.mode==='off'?'off':'fsr',
    LARP_FRAME_RATE:String(req.cap),LARP_CARD_TIMES:req.cardTimes?'1':'0'};
  assert.equal(env.LARP_DISPLAY_MODE,'borderless');
  assert.equal(env.LARP_FRAME_GENERATION,'off');
  assert.equal(env.LARP_RT,'hardware');assert.equal(env.LARP_RESOLUTION,'3840x2160');
  assert(!env.JJAM_QA_PAD&&!env.JJAM_QA_DRIVE&&!env.LARP_GPU_TIMING);
  return env;
}
