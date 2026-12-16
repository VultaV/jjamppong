import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {calibrationEnvironment} from './launch-atlas.mjs';
import {environment} from './diagnostic.mjs';

export const control='2026-12-15T05-58-30-755Z-4k60-atlas-visibility';
const hash=data=>createHash('sha256').update(data).digest('hex');
const base=readFileSync(resolve(import.meta.dirname,'../play-atlas/logs',control,'request.json'));
assert.equal(hash(base),'ac2646e99a10037e460ae4feb63ea5084db1bd7889148ef1795319e461f7fcff');
export function controlRequest(){return JSON.parse(base)}
export function testRequest(){
  return {...controlRequest(),balance:'atlas-calibration',cardTimes:false,fsrTimes:false};
}
export function checkPair(a,b){
  assert.deepEqual(a,controlRequest());
  assert.deepEqual(b,testRequest());
  const paths={data:'test/data',cache:'test/cache',frames:'logs/frames',trace:'logs/frametimes.us'};
  const env=r=>calibrationEnvironment(r,environment({LARP_CARD_TIMES:'invalid',JJAM_QA_DRIVE:'1',
    LARP_GPU_TIMING:'0',LARP_FRAME_GENERATION:'2'},'timing',r.sha256,paths));
  const x=env(a),y=env(b);
  assert.equal(x.LARP_CARD_TIMES,'1');
  assert.equal(x.LARP_GPU_TIMING,undefined);
  assert.equal(x.LARP_FRAME_GENERATION,'off');
  assert.equal(x.LARP_RT,'hardware');
  assert.equal(x.LARP_RESOLUTION,'3840x2160');
  assert.equal(x.LARP_UPSCALER,'fsr');
  assert.equal(x.LARP_UPSCALER_SCALE,String(2/3));
  assert.deepEqual(y,{...x,LARP_CARD_TIMES:'0'});
  return {controlHash:hash(base),expectedDelta:{LARP_CARD_TIMES:['1','0']},unchanged:['shader set','seed','rt','output','upscaler','fg','capture','offDiag','qaPad']};
}
if(import.meta.main){
  assert.equal(process.argv.length,3);
  const {req,launch}=JSON.parse(readFileSync(process.argv[2]));
  assert.equal(launch,false);
  console.log(JSON.stringify(checkPair(controlRequest(),req)));
}
