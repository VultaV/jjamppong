import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {SeedStore,stopped} from './seed.mjs';
import {waterCache} from './warm.mjs';
import {pilotRuntime,separateArm,prepareVolume} from './lmb-storage.mjs';
import {checkDrawnOption,drawnPlan} from './lmb-drawn.mjs';
export const runtime=join(base,'play-lmb'), report=join(base,'reports/vram/lmb-pilot');

export function prepare(arm,create=false,drawn=false){
  assert(/^pad-[1-9][0-9]?$/.test(arm));
  checkDrawnOption(arm,true,drawn);
  stopped();
  const runtime=pilotRuntime(arm);
  if(separateArm(arm))prepareVolume();
  const plan=drawn?drawnPlan(base,create):null;
  if(create&&!fs.existsSync(runtime)){
    fs.mkdirSync(runtime);
    for(const d of ['tests','logs'])fs.mkdirSync(join(runtime,d));
  }
  for(const d of ['tests','logs'])pathCheck(join(runtime,d));
  const store=new SeedStore(base);
  const profile=store.waterTrial(create,arm,true);
  const {slots,digest,fullDigest}=profile;
  const values={slots,digest,fullDigest};
  if(plan)assert.deepEqual(values,plan.seed);
  const cache=waterCache(create,arm,true,drawn);
  assert.deepEqual(store.waterTrial(false,arm,true),profile);
  const receipt=join(report,'seed-'+arm+'.json');
  if(create)fresh(receipt,JSON.stringify(values,null,2)+'\n');
  assert.deepEqual(JSON.parse(read(receipt)),values);
  stopped();
  return {...profile,cache};
}
export function inputArgs([arm,flag,...extra]){
  assert(/^pad-[1-9][0-9]?$/.test(arm)&&!extra.length);
  assert(flag===undefined||flag==='--drawn');
  const drawn=flag==='--drawn';
  checkDrawnOption(arm,true,drawn);
  return {arm,drawn};
}
if(import.meta.main){
 const {arm,drawn}=inputArgs(process.argv.slice(2));
 console.log(JSON.stringify(prepare(arm,true,drawn).slots));
}
