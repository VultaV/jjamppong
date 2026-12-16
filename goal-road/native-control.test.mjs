import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {launchMode} from './water-auto.mjs';
import {minuteMode} from './pilot-check.mjs';
import {nativeProof,validate} from './water-pilot.mjs';
import {nativeEngine,nativeSource,isMinute,isQuality,isNativeMinute,anchorRequest,qualityProof} from './pilot-quality.mjs';
import {read,base} from './vram-package.mjs';
import {playerHash} from './launch.mjs';

test('native minute has a separate 30 FPS launch, no FSR or profile shortcuts',()=>{
 for(const mode of ['native-minute','native-minute-prepared']){
   const minute=minuteMode(mode,true,false);
   assert.equal(minute,'native');
   assert.equal(launchMode(true,false,false,false,false,minute),'native-play');
   assert.throws(()=>minuteMode(mode,false,false));
   assert.throws(()=>minuteMode(mode,true,true));
   for(const tuple of [[false,false,false,false,false],[true,true,false,false,false],
     [true,false,true,false,false],[true,false,false,'plan',false],[true,false,false,false,true]])
     assert.throws(()=>launchMode(...tuple,minute));
 }
 for(const invalid of ['native','native-minute-prepare','native-minute-prepared-x','quality-native','quality-native-minute'])
   assert.throws(()=>minuteMode(invalid,true,false));
 for(const [mode,launch] of [['quality-minute','minute-play'],['quality-copy','copy-play'],
   ['quality-anchor','anchor-play'],['quality-focus-base','focus-base-play']]){
   const route=minuteMode(mode+'-prepared',true,false);
   assert.equal(launchMode(true,true,false,false,false,route),launch);
   assert.throws(()=>launchMode(true,false,false,false,false,route));
 }
 assert.equal(launchMode(true,false,false,false,false,minuteMode('prepared',false,false)),'lmb-play');
});

test('native minute receipts are exact and bound to a pinned executable',()=>{
 if(!/^[0-9A-F]{64}$/.test(nativeEngine)){
   assert(!isMinute(nativeEngine)&&!isNativeMinute(nativeEngine));
   assert.throws(()=>anchorRequest(nativeEngine));
   return;
 }
 const id='lmb-pad-19';
 assert(isMinute(nativeEngine)&&isNativeMinute(nativeEngine)&&!isQuality(nativeEngine));
 const job={...anchorRequest(nativeEngine),balance:id,qaPad:true,playerHash,waterReport:true,parkedFixture:'v457',
   lmbReport:true,isolatedPad:true,verified:{engine:nativeEngine,source:nativeSource}};
 validate(id,job);
 for(const change of [{anchorMode:'Observe'},{rtPace:true},{cardSnapshot:true},{mode:'quality'},{profile:'4k60'},
    {guardProfile:false},{cap:60},{fg:true},{rt:'off'},{scale:2/3},{minuteProtocol:0},{tileLog:false},
    {waterReport:false},{requiredExtent:'2560x1440'},{requiredPages:16384},{nativeIniSha256:''},
    {parkedFixture:'v456'},{verified:{engine:nativeEngine,source:''}},{memory:{...job.memory,LARP_UPSCALER:'fsr'}}])
   assert.throws(()=>validate(id,{...job,...change}));
 assert.throws(()=>validate('pad-19',{...job,balance:'water-pad-19'}));
});

test('live native evidence waits for a complete world draw and rejects a changed route',()=>{
 const file=join(base,'play-lmb/logs/2026-12-15T15-52-07-908Z-4k30-lmb-pad-6/play.log.err');
 const raw=read(file).toString();
 const end=raw.indexOf('Jjamppong QA started seq=2');
 assert(end>0);
 const log=raw.slice(0,end);
 assert(nativeProof(log).length>0);
 assert.throws(()=>qualityProof(log));
 for(const fragment of ['native guard verified','capacities verified','Jjamppong upscaler route',
    'host ray tracing: on,','Jjamppong presentation route','Jjamppong MRT candidate','pipelines: the title']){
   const missing=log.split('\n').filter(s=>!s.includes(fragment)).join('\n');
   assert.deepEqual(nativeProof(missing),[],fragment);
 }
 assert.deepEqual(nativeProof(log.slice(0,log.indexOf('Jjamppong MRT candidate')+25)),[]);
 assert.deepEqual(nativeProof(log.replaceAll('depth_w=3840','depth_w=2560')),[]);
 const route=log.split('\n').find(s=>s.includes('Jjamppong presentation route'));
 for(const conflicting of ['Jjamppong FSR dispatch','host ray tracing: off','native guard: unsupported build or console',
   'Jjamppong upscaler route picked=6 answered=6 layer_wanted=true',route.replace('running=false','running=true'),
   route.replace('generated_each=0','generated_each=1'),route.replace('swap_w=3840','swap_w=2560')])
   assert.throws(()=>nativeProof(log+'\n'+conflicting+'\n'));
});
