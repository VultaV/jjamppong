// Runtime-only variation of the pinned Native 2 binary. No persistent option.
import assert from 'node:assert/strict';
import {nativeEnv} from './native-check.mjs';
import {nativeBuild} from './native-builds.mjs';
import {nativeModes,native2Modes,ahead,card,remat,repeat,profile} from './native-modes.mjs';
export {ahead,card,repeat};
// Fresh data/cache paths and receipt, identical rendering options to the first control.
const timedControl=mode=>mode===card||mode===repeat;
export function baseMode(mode) {
  assert(nativeModes.includes(mode));
  return native2Modes.includes(mode)?'native2':'native';
}
export function runEnvironment(mode,parent,paths,exe){
  assert.equal(nativeBuild(baseMode(mode)).exe,exe);
  const result=nativeEnv(parent,paths,exe);
  assert(!Object.keys(result).some(k=>/^LARP_(GPU_TIMING|SUBMIT_AHEAD)$/i.test(k)));
  assert.equal(result.LARP_CARD_TIMES,'0');
  assert.equal(result.LARP_ONE_QUEUE,'1');
  assert.equal(result.LARP_SEND_AS_PREPARED,'0');
  if(mode===ahead)result.LARP_SUBMIT_AHEAD='1';
  assert(!Object.keys(result).some(k=>/^LARP_SHADER_PROFILES$/i.test(k)));
  if(timedControl(mode)||mode===remat)result.LARP_CARD_TIMES='1';
  if(mode===remat)result.LARP_SHADER_PROFILES=profile;
  return result;
}
export function label(mode){
  baseMode(mode);
  if(mode===remat)return {cardTimes:true,shaderProfile:profile};
  return mode===ahead?{submitAhead:true}:timedControl(mode)?{cardTimes:true}:{};
}
