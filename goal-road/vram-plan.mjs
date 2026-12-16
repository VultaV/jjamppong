// Offline comparison plans. Only extract pixel and memory settings. Never reuse a run path.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runEnvironment} from './native-submit.mjs';
import {nativeBuild} from './native-builds.mjs';
import {remat} from './native-modes.mjs';
import {calibrationEnvironment} from './launch-atlas.mjs';
import {testRequest} from './calibration-profile.mjs';
import {environment} from './diagnostic.mjs';
import {sha} from './shadow-local.mjs';
const root=resolve(import.meta.dirname,'..'), report=resolve(root,'reports/vram/checked');
export function variants(mode){
  assert(['native','quality'].includes(mode));
  const r=testRequest(),paths={data:'data',cache:'cache',trace:'trace',frames:'frames'};
  const run=mode==='native'?runEnvironment(remat,{},paths,nativeBuild('native2').exe):
       calibrationEnvironment(r,environment({},'timing',r.sha256,paths));
  const fields=['LARP_RESOLUTION','LARP_FRAME_RATE','LARP_UPSCALER','LARP_RT','LARP_FRAME_GENERATION',
       'JJAM_HEAP_REPORT','JJAM_RESIDENCY_REPORT'];
  const result=Object.fromEntries(fields.map(k=>[k,run[k]]));
  assert.deepEqual(Object.values(result),['3840x2160',mode==='native'?'30':'60',mode==='native'?'off':'fsr','hardware','off','1','1']);
  if(mode==='quality'){
    assert.equal(run.LARP_UPSCALER_SCALE,String(2/3));
    result.LARP_UPSCALER_SCALE=run.LARP_UPSCALER_SCALE;
  }else assert.equal(run.LARP_UPSCALER_SCALE,undefined);
  const control={...result,LARP_CARD_TIMES:'0',JJAM_RT_IDLE_STATS:'1',JJAM_BAND_STATS:'1',
    JJAM_RT_PRESSURE_IDLE:'0',LARP_CARD_HEAP_MB:'128',LARP_TEX_BLOCK_MB:'128',LARP_COPY_SLAB:'1'};
  const tweaks={rt:['JJAM_RT_PRESSURE_IDLE','1'],texture:['LARP_TEX_BLOCK_MB','64'],
                card:['LARP_CARD_HEAP_MB','64'],copies:['LARP_COPY_SLAB','0']};
  return Object.fromEntries([['control',control],...Object.entries(tweaks).map(([name,[key,val]])=>{
    const arm={...control,[key]:val};
    assert.deepEqual(Object.keys(arm).filter(k=>arm[k]!==control[k]),[key]);
    return [name,arm];
  })]);
}
export function plan() {
 const stage=JSON.parse(readFileSync(resolve(report,'stage.json')));
 assert.equal(stage.output,'4047144f89bb0f4beb51254202e3fbc6448684f9c654c296e08c90b0f4db6b41');
 const src=resolve(root,'bench-vram2/crates/larp-gpu/src');
 for(const f of stage.changed)assert.equal(sha(readFileSync(resolve(root,'bench-vram2',f.path))),f.after);
 for(const [file,name] of [['texheap','LARP_TEX_BLOCK_MB'],['ownedslab','LARP_COPY_SLAB'],['heaps','LARP_CARD_HEAP_MB']])
   assert(readFileSync(resolve(src,file+'.rs'),'utf8').includes('"'+name+'"'));
 return {status:'not_launched',source:stage.output,scope:'Settings for matched new runs only. No launcher paths, save, cache, or engine hash substitution.',
   conditions:['Use one build per pair, same graphics profile, warmed isolated caches, identical save copies, camera and route.',
     'Collect control first. Discard incomplete counter pairs and exclude refused or fallback samples from reuse decisions.',
     'Report measured internal size, card budget, at-budget fraction, near band losses, pacing, P99 and long Present waits. Validate images separately.',
     'Check a minimum of 45 minutes of comparable world play. No score or FPS claims from these plans.'],
   native:variants('native'),quality:variants('quality')};
}
if(import.meta.main){
 const output=JSON.stringify(plan(),null,2)+'\n';
 if(process.argv[2]==='--save'){
   const path=resolve(report,'plan.json');
   try{writeFileSync(path,output,{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e;assert.equal(readFileSync(path,'utf8'),output)}
 }else process.stdout.write(output);
}
