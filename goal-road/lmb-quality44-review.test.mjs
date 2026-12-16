// Replay the closed control only. Changes to requests and logs stay in memory.
import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {location} from './pilot-review.mjs';
import {read,base} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {quality44Arm,quality44Request,quality44Ini,quality44Bytes} from './lmb-quality44.mjs';
import {reference,summarize} from './lmb-reflection-review.mjs';
import {fiveSettings,checkInputs,compare42} from './lmb-quality44-review.mjs';

const {req,run,folder}=location('lmb-pad-42');
const old=read(join(run,'play.log')).toString();
const expected=[
 ['global_illumination_quality','medium',1,'high',2],
 ['lighting_quality','medium',1,'high',2],
 ['reflection_quality','low',0,'high',2],
 ['bvh_quality','high',2,'ultra',3],
 ['directional_screen_space_shadow_quality','0',0,'2',2]
];
const override=([name,prior,,value])=>name+' '+value+" (the title's "+prior+'), ';
function simulated(rows){
 let log=old.replace("rt_directional_shadows high (the title's low)",
   rows.map(override).join('')+"rt_directional_shadows high (the title's low)");
 for(const [name,prior,initial,value,actual] of rows){
   const prefix='Jjamppong first quality '+name+' initial='+initial+' actual=';
   const before=prefix+initial+' override=false initial_name='+prior+' actual_name='+prior;
   assert(log.includes(before));
   log=log.replace(before,prefix+actual+' override=true initial_name='+prior+' actual_name='+value);
 }
 return log;
}
const next=simulated(expected);
const prior={req,seed:JSON.parse(read(join(folder,'seed-pad-42.json'))),
 warm:JSON.parse(read(join(folder,'warm-pad-42.json')))};
const current={req:{...req,balance:quality44Arm,...quality44Request},
 seed:{slots:req.slots,digest:quality44Request.inputSha256,fullDigest:quality44Request.fullDigest},
 warm:{...prior.warm,mode:quality44Arm}};

test('five startup values including numeric screen-space shadows, with all other values unchanged',()=>{
 const result=fiveSettings(old,next);
 assert.equal(result.length,23);
 for(const [key,prior,initial,label,number] of expected){
   assert.deepEqual(result.find(r=>r.key===key),{key,before:{number:initial,label:prior},after:{number,label},override:true});
 }
 const ini=read(join(base,'play-lmb/tests/pad-29/data/7952987A/settings.ini'));
 const actual=quality44Bytes(ini);
 const lines=ini.toString('latin1').split('\n'),after=actual.toString('latin1').split('\n');
 const differences=after.filter((v,i)=>v!==lines[i]).map(s=>s.trim()).sort();
 assert.deepEqual(differences,expected.map(([name,,,value])=>name+' = '+value).sort());
 assert.equal(sha(actual),quality44Ini);
});
test('each of the five overrides requires independent readback, without duplicates or lower settings',()=>{
 for(const e of expected){
   const key=e[0];
   assert.throws(()=>fiveSettings(old,simulated(expected.filter(row=>row!==e))));
   assert.throws(()=>fiveSettings(old,next.replace(override(e),'')));
   assert.throws(()=>fiveSettings(old,next.replace(override(e),override(e).repeat(2))));
   const row=next.split(/\r?\n/).find(s=>s.startsWith('Jjamppong first quality '+key+' '));
   assert.throws(()=>fiveSettings(old,next.replace(row,row.replace('override=true','override=false'))));
   assert.throws(()=>fiveSettings(old,next.replace(row,row.replace('actual='+e[4],'actual=1'))));
   assert.throws(()=>fiveSettings(old,next+'\n'+row));
 }
});
test('all 18 other readbacks and non-quality startup options are protected',()=>{
 const others=next.split(/\r?\n/).filter(row=>row.startsWith('Jjamppong first quality ')&&
   !expected.some(([name])=>row.startsWith('Jjamppong first quality '+name+' ')));
 assert.equal(others.length,18);
 for(const row of others){
   // Even a consistent replacement of the initial value and readback must fail.
   const changed=row.replace(/(initial|actual)=\S+/g,'$1=0').replace(/(initial|actual)_name=\S+/g,'$1_name=low');
   assert.notEqual(changed,row);
   assert.throws(()=>fiveSettings(old,next.replace(row,changed)));
 }
 assert.throws(()=>fiveSettings(old,next.replace('draw_scale 115%','extra 42, draw_scale 115%')));
});
test('no substitution of trial 43, seed, warm cache, render settings or binary',()=>{
 assert.equal(checkInputs(prior,current).ini,quality44Ini);
 for(const alter of [
   x=>x.req.balance='lmb-pad-43', x=>x.req.qualityIni='0'.repeat(64),
   x=>x.req.reflectionIni=quality44Ini, x=>x.req.fullDigest=req.fullDigest,
   x=>x.req.memory.LARP_FRAME_GENERATION='on', x=>x.req.sha256='0'.repeat(64),
   x=>x.seed.digest=req.inputSha256, x=>x.seed.slots.SARC0015='v456',
   x=>x.warm.mode=req.balance,x=>x.warm.stats.shaders.bytes++
 ]){
   const altered=structuredClone(current);
   alter(altered);
   assert.throws(()=>checkInputs(prior,altered));
 }
});
test('the closed control reproduces zero deltas, missing family times stay unknown',async()=>{
 const {baseline,previousGpu,prior:verified}=await reference();
 assert.deepEqual(verified,prior);
 const lab=join(base,'reports/vram/lmb-triple');
 const review=JSON.parse(read(join(lab,'review-42.json')));
 const {metrics,gpu}=summarize(review,read(join(run,'play.log.err')),read(join(run,'frametimes.us')),
   read(join(lab,'memory-42.ndjson')),baseline.exit);
 const diff=()=>compare42(baseline,previousGpu,review.window,gpu,metrics.peakDedicatedBytes);
 assert.deepEqual(diff(),{fps:0,low1Fps:0,p99ms:0,maxMs:0,peakDedicatedBytes:0,graphicsMs:0,computeOnGraphicsMs:0,
   listedFamilyMsPerFrame:{reflection:0,gi:0,lighting:0,rt:0,shadow:0}});
 delete gpu.queues.graphics.listedFamilyMsPerFrame.reflection;
 assert.equal(diff().listedFamilyMsPerFrame.reflection,null);
 gpu.labelSHA256='changed';
 assert.throws(diff);
});
