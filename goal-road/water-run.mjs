// Isolated 4K trials. Deployment never reads a save. Preparation requires
// the previous game to have exited normally, and execution uses only a copy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,relative,dirname,resolve,isAbsolute} from 'node:path';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {base,runtime as previous,read,pathCheck,integrity,fresh} from './vram-package.mjs';
import {stage} from './water-stage.mjs';
import {sha} from './shadow-local.mjs';
import {makeRun} from './vram-run.mjs';
import {verifyRuntime,playerFrame,playerHash} from './launch.mjs';
import {SeedStore,stopped} from './seed.mjs';
import {reflectionArm,reflectionRequest} from './lmb-reflection43.mjs';
import {quality44Arm,quality44Request} from './lmb-quality44.mjs';
import {ini} from './native-check.mjs';
import {waterCache} from './warm.mjs';
import {anchorEnv,anchorRequest,byMode,byEngine,isNativeMode,timedGroups,assertObserverRoute,validateC56,validateQobserve,validateFlight,validateTriple,refitArm,scratchArm,unprofiledArm,isUnprofiled,validateRefit,validateNative48} from './pilot-quality.mjs';
import {configure} from './diagnostic.mjs';
import {variants} from './vram-plan.mjs';
import {qualityEnv,qualityRequest,qEngine,qSource,qPackage,drawnArm} from './pilot-quality.mjs';
import {heapGapArm,assertHeapGap} from './pilot-quality.mjs';
import {minuteEnv,minuteRequest,minuteEngine,minuteSource,minutePackage} from './pilot-quality.mjs';
import {focusEnv,focusRequest,focusEngine,focusSource,focusPackage,focusModes,isMinute} from './pilot-quality.mjs';
import {prepare as pilotInputs,report as pilotReport} from './lmb-input.mjs';
import {pilotRuntime} from './lmb-storage.mjs';
import {arm27,spec27,validate27,requireApproval27} from './lmb-27-arm.mjs';
import {arm28,validate28} from './lmb-28-arm.mjs';
import {arm31,validate31} from './lmb-31-arm.mjs';
import {arm33,validate33} from './lmb-33-arm.mjs';
import {poolArm,validatePool,selectPool,rejectFailedPool} from './lmb-pool-arm.mjs';
import {shiftArm,validateShift} from './lmb-shift-arm.mjs';
import {maskArm,validateMask} from './lmb-mask-arm.mjs';
import {materialArm,validateMaterial} from './lmb-material-arm.mjs';
const release=join(base,'bench-water/target/release'),runtime=join(base,'play-water');
const report=join(base,'reports/vram/water'),exe='Jjamppong.exe';
const cone=join(base,'variants','cone');
const zeroArm='lmb-pad-22';
const boundArm='lmb-pad-23';
const quadArm='lmb-pad-25';
const hitArm='lmb-pad-26';
const isZeroArm=arm=>arm===zeroArm||arm===boundArm;
// A separate test asset. Loading this module is unnecessary for ordinary
// trials, and its certificate must be recomputed for each validation.
const requireHere=createRequire(import.meta.url);
function certifiedZero(arm){
 assert(isZeroArm(arm));
 const {folder,receipt}=arm===boundArm?requireHere('./lmb-zero-bind.mjs').boundPackage():requireHere('./lmb-zero-pack.mjs').zeroPackage();
 assert(isAbsolute(folder)&&resolve(folder)===folder&&relative(cone,folder)!=='','distinct absolute shader folder required');
 assert.match(receipt,/^[a-f0-9]{64}$/,'invalid zero product certificate');
 return {folder,receipt};
}
const source='549e68a1ec39cb1ae4efbb97f5e3e7d1f29bd6f77567c4ae8d73331c49b5c154';
export const engine='16AC75B8BDE87C80AEB6ABDAA2E204521341EEC8D63A0185CA101B0B2CCC28A1';
export const pilotEngine='17EA63717797DAD5C2CE8CC537BAF7BBDCB06144C3CC77338B37B53F738A6AD2';
export const pilotPackage=join(base,'play-lmb-idle');
const original={engine,source,runtime,report,release,stage:'native'};
const fullRecipe=mode=>timedGroups(mode)||mode==='native48';
const focus={engine:focusEngine,source:focusSource,runtime:focusPackage,report:join(base,'reports/vram/lmb-focus'),
  release:join(base,'bench-lmb-focus/target/release'),stage:'focus-quality'};
function select(minute,fsr,lab){
 const profile=byMode(minute);
 if(profile)return {...profile,report:join(base,'reports/vram/lmb-'+profile.mode),
   release:join(base,profile.mode==='exact'?'bench-lmb-zero':'bench-lmb-'+profile.mode,'target/release')};
 assert(typeof minute==='boolean'||focusModes.includes(minute));
 return typeof minute==='string'?focus:minute?timing:fsr?quality:lab?pilot:original;
}
const timing={engine:minuteEngine,source:minuteSource,runtime:minutePackage,report:join(base,'reports/vram/lmb-minute'),
  release:join(base,'bench-lmb-minute/target/release'),stage:'minute-quality'};
const quality={engine:qEngine,source:qSource,runtime:qPackage,report:join(base,'reports/vram/lmb-qs'),
  release:join(base,'bench-lmb-qs/target/release'),stage:'idle-quality'};
const pilot={engine:pilotEngine,source:'6232bf2a964767d261965eb3fc9ed002212e3b87b9e3b89a9bff2133192781b4',
   runtime:pilotPackage,report:join(base,'reports/vram/lmb-idle'),release:join(base,'bench-lmb-idle/target/release'),stage:'idle'};
function scan(name,f,{report,engine}){
 const lines=read(join(report,name+'.log')).toString().trim().split(/\r?\n/);
 assert.equal(lines[0],'SHA256 '+engine);
 assert(lines.includes('Scanning '+f+' found no threats.')&&lines.at(-1)==='ExitCode 0');
}
function releaseBytes(profile){
 const {release,engine}=profile;
 const f=join(release,'vodka.exe'),other=join(release,'deps/vodka.exe');
 pathCheck(release);pathCheck(dirname(other));
 const info=p=>{const st=fs.lstatSync(p,{bigint:true});assert(st.isFile()&&st.nlink===2n&&!st.isSymbolicLink());return st;};
 const a=info(f),b=info(other);
 assert.equal(a.dev,b.dev);assert.equal(a.ino,b.ino);
 const bytes=fs.readFileSync(f);
 assert.equal(sha(bytes).toUpperCase(),engine);
 scan('release-scan',f,profile);
 return bytes;
}
export function pack(create=false,lab=false,fsr=false,minute=false){
 assert(!fsr||lab);
 assert(!minute||(lab&&fsr===!isNativeMode(minute)));
 const profile=select(minute,fsr,lab);
 const {engine,runtime,source}=profile;
 assert(/^[0-9A-F]{64}$/.test(engine));
 if(fullRecipe(minute))assert.equal(byEngine(engine),byMode(minute),'profile build is not pinned');
 assert.equal(stage(false,profile.stage).output,source);
 const titleHash=integrity();
 const binary=releaseBytes(profile);
 const files=JSON.parse(read(join(previous,'files.json')));
 assert.equal(Object.keys(files).length,205);
 files[exe]=engine;
 const manifest=JSON.stringify(files,null,2)+'\n';
 if(create){
   fs.mkdirSync(runtime);
   for(const d of ['tests','logs'])fs.mkdirSync(join(runtime,d));
   fs.mkdirSync(join(runtime,'ultrawide'));
   fresh(join(runtime,'files.json'),manifest);
   fresh(join(runtime,'ultrawide/uw-options.ini'),ini);
 }
 pathCheck(runtime);
 assert.equal(read(join(runtime,'files.json')).toString(),manifest);
 for(const d of ['tests','logs','ultrawide'])pathCheck(join(runtime,d));
 assert.deepEqual(fs.readdirSync(join(runtime,'ultrawide')),['uw-options.ini']);
 assert.equal(read(join(runtime,'ultrawide/uw-options.ini')).toString(),ini);
 const allowed=new Set(['files.json','tests','logs','ultrawide']);
 for(const [rel,digest] of Object.entries(files)){
   const dest=resolve(runtime,rel);
   assert.equal(relative(runtime,dest),rel);allowed.add(rel.split(/[\\/]/)[0]);
   if(create){
     const buf=rel===exe?binary:read(join(previous,rel));
     assert.equal(sha(buf),digest.toLowerCase());
     if(dirname(dest)!==runtime)fs.mkdirSync(dirname(dest),{recursive:true});
     fresh(dest,buf);
   }
   assert.equal(sha(read(dest)),digest.toLowerCase());
 }
 assert.deepEqual(fs.readdirSync(runtime).sort(),[...allowed].sort());
 for(const d of ['D3D12','fsr','licenses','shader-replace']){
   for(const name of fs.readdirSync(pathCheck(join(runtime,d))))assert(Object.hasOwn(files,join(d,name)));
 }
 if(!create)scan('deployed-scan',join(runtime,exe),profile);
 return {source,engine,manifest:sha(manifest),titleHash};
}
export function waterEnv(paths,parent={}){
 const env=makeRun('control',paths,parent);
 env.JJAM_WATER_REPORT='1';
 assert.equal(env.LARP_RT,'hardware');
 assert.equal(env.LARP_FRAME_GENERATION,'off');
 assert.equal(env.LARP_UPSCALER,'off');
 assert.equal(env.LARP_RESOLUTION,'3840x2160');
 assert.equal(env.LARP_FRAME_RATE,'30');
 return env;
}
export function trial(action,arm='control',lab=false,fsr=false,titleFlags=false,profiled=false,drawn=false,minute=false){
 assert(!minute||(lab&&fsr===!isNativeMode(minute)&&!titleFlags&&!profiled&&!drawn&&arm!=='control'));
 drawnArm(arm,lab,fsr,titleFlags,profiled,drawn);
 assert([false,true,'plan'].includes(profiled));
 assert(!profiled||(fsr&&!titleFlags));
 assert(!titleFlags||fsr);
 assert(!fsr||lab);
 assert(lab?['check','play'].includes(action):['prepare','check','play'].includes(action));
 const {engine,runtime:binaryDir}=select(minute,fsr,lab);
 const runtime=lab?pilotRuntime(arm):original.runtime,report=lab?pilotReport:original.report;
 assert(!lab||arm!=='control');
 assert(arm==='control'||/^pad-[1-9][0-9]?$/.test(arm));
 const pad=arm!=='control',mode=(lab?'lmb-':'water-')+arm;
 assertReleaseAllowed(action,engine,minute,mode);
 assertObserverRoute(mode,minute);
 if(mode===arm27)assert(minute==='profile'&&byEngine(engine)?.mode==='profile','trial 27 requires the profile route');
 if(mode===arm28)assert(minute==='profile'&&byEngine(engine)?.mode==='profile','trial 28 requires the profile route');
 if(mode===arm31)assert(minute==='profile'&&byEngine(engine)?.mode==='profile','trial 31 requires the profile route');
 if(mode===arm33)assert(minute==='profile'&&byEngine(engine)?.mode==='profile','trial 33 requires the profile route');
 if(mode===poolArm)assert(minute==='profile'&&byEngine(engine)?.mode==='profile','placed pool requires Quality profile');
 if(action==='play')rejectFailedPool(mode);
 if(mode===shiftArm)assert(minute==='profile'&&byEngine(engine)?.mode==='profile','35 requires Quality profile');
 if(mode===maskArm)assert(minute==='profile'&&byEngine(engine)?.mode==='profile','37 requires Quality profile');
 if(mode===materialArm)assert(minute==='profile'&&byEngine(engine)?.mode==='profile','38 requires Quality profile');
 stopped();
 const verified=pack(false,lab,fsr,minute);
 const store=new SeedStore(base);
 const profile=lab?pilotInputs(arm,false,drawn):store.waterTrial(action==='prepare',arm);
 const {work,data,slots,digest,fullDigest}=profile;
 const cache=lab?profile.cache:waterCache(action==='prepare',arm);
 const run=join(runtime,'logs',new Date().toISOString().replace(/[:.]/g,'-')+(fsr?'-4k60-':'-4k30-')+mode);
 const frames=join(run,'frames');
 const paths={data,cache,frames,trace:join(run,'frametimes.us')};
 const env=byEngine(engine)?anchorEnv(paths,process.env,engine,mode):engine===focusEngine?focusEnv(paths,process.env,minute):minute?minuteEnv(paths,process.env):fsr?qualityEnv(paths,process.env,titleFlags,profiled):waterEnv(paths,process.env);
 const title=verifyRuntime();
 const titleConfig=sha(fs.readFileSync(join(dirname(title),'MicrosoftGame.Config')));
 assert.equal(titleConfig,'d0d5e4777460045916046619cd0fd433aa251d4a74f4d91e83987588f907f80c');
 assert.equal(sha(fs.readFileSync(title)).toUpperCase(),verified.titleHash);
 const settings=byEngine(engine)?anchorRequest(engine,mode):engine===focusEngine?focusRequest(minute):minute?minuteRequest():fsr?qualityRequest(titleFlags,profiled):{...configure('taau',engine),cardTimes:false,guardProfile:true,
    requiredExtent:'3840x2160',requiredPages:32768,memory:variants('native').control,
    nativeIniSha256:sha(ini)};
 const request={...settings,balance:mode,waterReport:true,inputSha256:digest,fullDigest,slots,titleConfig,verified};
 if(minute==='profile'&&isZeroArm(mode)){
   const {folder,receipt}=certifiedZero(mode);
   env.LARP_SHADER_REPLACE=folder;
   request.zeroProduct=receipt;
 }
 if(minute==='profile'&&mode===quadArm){
   const {folder,receipt}=requireHere('./lmb-quad-pack.mjs').quadPackage();
   env.LARP_SHADER_REPLACE=folder;
   request.quadReuse=receipt;
 }
 if(minute==='profile'&&mode===hitArm){
   const {folder,receipt}=requireHere('./lmb-hit-pack.mjs').hitPackage();
   env.LARP_SHADER_REPLACE=folder;
   request.sharedHit=receipt;
 }
 if(mode===arm31){
   const {folder,receipt}=requireHere('./lmb-water-pack.mjs').waterPackage();
   env.LARP_SHADER_REPLACE=folder;
   request.waterSlice=receipt;
 }
 if(mode===arm33){
   const {folder,receipt}=requireHere('./lmb-wave-pack.mjs').wavePackage();
   env.LARP_SHADER_REPLACE=folder;
   request.waveShadow=receipt;
 }
 if(mode===arm27){
   env.LARP_SHADER_PROFILES=spec27;
   request.shaderProfile=spec27;
 }
 if(mode===arm28){
   env.LARP_HEAP_SCATTER='1';
   request.heapScatter=true;
 }
 if(mode===poolArm){
   selectPool(env);
   request.placedPool=true;
 }
 if(mode===shiftArm){
   const {folder,receipt}=requireHere('./lmb-shift-pack.mjs').shiftPack();
   env.LARP_SHADER_REPLACE=folder;
   request.boundedShift=receipt;
 }
 if(mode===maskArm){
   const {folder,receipt}=requireHere('./lmb-mask-pack.mjs').maskPack();
   env.LARP_SHADER_REPLACE=folder;
   request.maskCut=receipt;
 }
 if(mode===materialArm){
   const {folder,receipt}=requireHere('./lmb-material-pack.mjs').materialPack();
   env.LARP_SHADER_REPLACE=folder;
   request.materialLookup=receipt;
 }
 if(drawn)request.drawnReceipt=sha(read(join(report,'drawn-'+arm+'.json')));
 if(pad){
   assert.equal(sha(read(playerFrame)),playerHash);
   assert(!Object.keys(env).some(k=>/^(?:LARP_INPUT_SCRIPT|JJAM_QA_.+)$/i.test(k)));
   env.JJAM_QA_PAD='1';
   Object.assign(request,{qaPad:true,qaDrive:false,playerHash});
   if(lab){
     assert.equal(env.LARP_NO_MODS,'1');
     assert.equal(slots.SARC0015,'v457');
     if(mode===reflectionArm||mode===refitArm||mode===scratchArm||mode===unprofiledArm||mode===heapGapArm||mode===quality44Arm){
       const variant=mode===quality44Arm?quality44Request:reflectionRequest;
       assert.equal(digest,variant.inputSha256);
       assert.equal(fullDigest,variant.fullDigest);
       Object.assign(request,variant);
     }else assert.equal(fullDigest,'b782e572100dc737ba8acfa8433d9a68bd1382ee4ea03f5a05b132e74b452b78');
     Object.assign(env,{JJAM_LMB_REPORT:'1',JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457'});
     if(minute)env.JJAM_QA_MINUTE='1';
     Object.assign(request,{lmbReport:true,isolatedPad:true,parkedFixture:'v457'});
   }
 }
 const submission=fullRecipe(minute)?request:settings;
 if(byEngine(engine))assertSafeSubmission(env,submission);
 const saved=join(report,pad?'input-'+arm+'.json':'input.json');
 if(action==='prepare'||(lab&&!fs.existsSync(saved)))fresh(saved,JSON.stringify(request,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(saved)),request);
 assert.deepEqual(store.waterTrial(false,arm,lab),lab?{work,data,...JSON.parse(read(join(report,'seed-'+arm+'.json')))}:profile);
 if(action!=='play')return {slots,verified,launch:false};
 // LMB 12 failed with a GPU page fault. The renderer defaults to LIVE
 // even for missing or unrecognized values. Do not allow implicit modes.
 assertSafeSubmission(env,submission);
 stopped();
 for(const d of [run,frames]){fs.mkdirSync(d);pathCheck(d)}
 if(pad){
   const bench=join(frames,'bench');
   fs.mkdirSync(bench);pathCheck(bench);
   fresh(join(bench,'player.png'),read(playerFrame));
   assert.equal(sha(read(join(bench,'player.png'))),playerHash);
 }
 fresh(join(run,'request.json'),JSON.stringify(request,null,2)+'\n');
 const out=fs.openSync(join(run,'play.log'),'wx'),err=fs.openSync(join(run,'play.log.err'),'wx');
 try{
   stopped();
   fresh(join(work,'started.json'),JSON.stringify({run:relative(runtime,run),mode,sha256:engine})+'\n');
   console.log('Water trial',run);
   const r=spawnSync(join(binaryDir,exe),['run',title,'--execute','--console','series-x','--','-skipToIIS'],
     {cwd:binaryDir,env,shell:false,stdio:['ignore',out,err]});
   fresh(join(run,'exit.json'),JSON.stringify({code:r.status,signal:r.signal,at:new Date().toISOString()})+'\n');
   if(r.error)throw r.error;
   process.exitCode=r.status??1;
   return {code:r.status};
 }finally{fs.closeSync(out);fs.closeSync(err)}
}
export function assertReleaseAllowed(action,engine,map,id){
 if(fullRecipe(map)||fullRecipe(byEngine(engine)?.mode)){
   assert(fullRecipe(map));
   assert.equal(byEngine(engine),byMode(map),'profile build is not pinned');
 }
 if(action==='play'){
   assert.notEqual(id,heapGapArm,'Trial 49 retired after DEVICE_REMOVED before the minute window.');
   assert(byEngine(engine)?.mode!=='flight'&&map!=='flight',
     'Flight trial 40 stopped on a relay timeout. Disabled pending an isolated fix.');
   assert(byEngine(engine)?.mode!=='qobserve'&&map!=='qobserve',
     'Quality observation trial 39 stopped on a relay timeout. Disabled pending an isolated fix.');
   assert(byEngine(engine)?.mode!=='retain'&&map!=='retain',
     'Retain trial 20 stopped on a relay timeout. Disabled pending an isolated fix.');
 }
 if(action==='play'&&engine===focusEngine){
   assert.equal(map,'base','LMB experimental host maps retired after device loss in trial 15');
 }
}
export function assertSafeSubmission(env,settings){
 validateC56(settings);
 validateQobserve(settings);
 validateFlight(settings);
 validateTriple(settings);
 validateRefit(settings);
 assertHeapGap(settings.balance,env);
 validateNative48(settings);
 const profile=byEngine(settings.sha256);
 const groups=timedGroups(profile?.mode);
 // Trial 47 keeps the full request and environment checks of trial 46.
 const gpuTimers=groups&&!isUnprofiled(settings.balance,settings.sha256);
 const single=validate27(settings);
 const scatter=validate28(settings);
 const water=validate31(settings);
 const wave=validate33(settings);
 const pool=validatePool(settings);
 const shift=validateShift(settings);
 const mask=validateMask(settings);
 const material=validateMaterial(settings);
 assert.deepEqual(Object.keys(env).filter(k=>/^LARP_HEAP_SCATTER$/i.test(k)),scatter?['LARP_HEAP_SCATTER']:[]);
 assert.deepEqual(Object.keys(env).filter(k=>/^LARP_SHADER_PROFILES$/i.test(k)),single?['LARP_SHADER_PROFILES']:[]);
 const zero=profile?.mode==='profile'&&isZeroArm(settings.balance);
 const quad=profile?.mode==='profile'&&settings.balance===quadArm;
 const hit=profile?.mode==='profile'&&settings.balance===hitArm;
 if(!hit)assert(!('sharedHit' in settings),'shared hit requires profile trial 26');
 if(!quad)assert(!('quadReuse' in settings),'quad reuse requires profile trial 25');
 const exact=profile?.mode==='exact';
 for(const object of [env,settings.memory??{}]){
   assert.deepEqual(Object.keys(object).filter(k=>/^JJAM_LMB_ZERO_PRODUCT$/i.test(k)),exact?['JJAM_LMB_ZERO_PRODUCT']:[]);
   if(exact)assert.equal(object.JJAM_LMB_ZERO_PRODUCT,'1');
 }
 assert.deepEqual(Object.keys(env).filter(k=>/^LARP_SHADER_REPLACE$/i.test(k)),['LARP_SHADER_REPLACE']);
 if(!zero){
   assert(!('zeroProduct' in settings),'zero product requires the pad-22 or pad-23 profile trial');
   if(!quad&&!hit&&!water&&!wave&&!shift&&!mask&&!material)assert.equal(env.LARP_SHADER_REPLACE,cone);
 }
 // Even LARP_GPU_TIMING=0 disables relay submissions. Never pass it to the host.
 assert(!Object.keys(env).some(k=>/^LARP_GPU_TIMING$/i.test(k)));
 assert.deepEqual(Object.keys(env).filter(k=>/^JJAM_GPU_SUMS$/i.test(k)),gpuTimers?['JJAM_GPU_SUMS']:[]);
 if(fullRecipe(profile?.mode)){
   const raw=anchorRequest(profile.engine,settings.balance);
   if(settings.qaPad===true){
     assert(/^lmb-pad-[1-9]\d?$/.test(settings.balance)&&settings.verified?.engine===profile.engine&&settings.verified.source===profile.source);
     assert(settings.parkedFixture==='v457'&&settings.isolatedPad===true&&settings.lmbReport===true&&settings.waterReport===true);
     assert.equal(settings.playerHash,playerHash);
     assert(!('rtBuildFlags' in settings||'drawnReceipt' in settings));
     assert(isNativeMode(profile.mode)?settings.requiredPages===32768:!('requiredPages' in settings));
     for(const [k,v] of Object.entries(raw))if(k!=='balance'&&k!=='qaPad')assert.deepEqual(settings[k],v,k);
   }else assert.deepEqual(settings,raw);
   // Rebuild all protected keys from the four run paths. No inherited switches,
   // case aliases, extra captures, controller scripts or alternate QA modes.
   const paths={data:env.LARP_DATA_DIR,cache:env.LARP_CACHE_DIR,frames:env.LARP_CAPTURE,trace:env.LARP_FRAMETIMES};
   assert(Object.values(paths).every(p=>typeof p==='string'&&p.length>0));
   const expected={...anchorEnv(paths,{},profile.engine,settings.balance),JJAM_QA_PAD:'1',JJAM_LMB_REPORT:'1',
     JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457',JJAM_QA_MINUTE:'1'};
   if(zero){
     assert(Object.hasOwn(settings,'zeroProduct'),'missing zero product certificate');
     assert.match(settings.zeroProduct,/^[a-f0-9]{64}$/);
     const {folder,receipt}=certifiedZero(settings.balance);
     assert.equal(settings.zeroProduct,receipt,'zero product certificate mismatch');
     expected.LARP_SHADER_REPLACE=folder;
   }
   if(quad){
     const {folder,receipt}=requireHere('./lmb-quad-pack.mjs').quadPackage();
     assert(Object.hasOwn(settings,'quadReuse')&&settings.quadReuse===receipt,'quad manifest mismatch');
     expected.LARP_SHADER_REPLACE=folder;
   }
   if(hit){
     const {folder,receipt}=requireHere('./lmb-hit-pack.mjs').hitPackage();
     assert(Object.hasOwn(settings,'sharedHit')&&settings.sharedHit===receipt,'hit manifest mismatch');
     expected.LARP_SHADER_REPLACE=folder;
   }
   if(water){
     const {folder,receipt}=requireHere('./lmb-water-pack.mjs').waterPackage();
     assert.equal(settings.waterSlice,receipt,'water slice manifest mismatch');
     expected.LARP_SHADER_REPLACE=folder;
   }
   if(wave){
     const {folder,receipt}=requireHere('./lmb-wave-pack.mjs').wavePackage();
     assert.equal(settings.waveShadow,receipt,'shadow manifest mismatch');
     expected.LARP_SHADER_REPLACE=folder;
   }
   if(single)expected.LARP_SHADER_PROFILES=spec27;
   if(scatter)expected.LARP_HEAP_SCATTER='1';
   if(pool)selectPool(expected);
   if(shift){
     const {folder,receipt}=requireHere('./lmb-shift-pack.mjs').shiftPack();
     assert.equal(settings.boundedShift,receipt,'shift manifest mismatch');
     expected.LARP_SHADER_REPLACE=folder;
   }
   if(mask){
     const {folder,receipt}=requireHere('./lmb-mask-pack.mjs').maskPack();
     assert.equal(settings.maskCut,receipt,'mask manifest mismatch');
     expected.LARP_SHADER_REPLACE=folder;
   }
   if(material){
     const {folder,receipt}=requireHere('./lmb-material-pack.mjs').materialPack();
     assert.equal(settings.materialLookup,receipt,'material manifest mismatch');
     expected.LARP_SHADER_REPLACE=folder;
   }
   const controlled=e=>Object.fromEntries(Object.entries(e).filter(([k])=>/^(LARP_|JJAM_|VODKA_|VICTORY_|VKD3D_)/i.test(k)));
   assert.deepEqual(controlled(env),controlled(expected));
 }else{
   assert(settings.tracePreset!=='gpu-groups'&&!Object.keys(settings.memory??{}).some(k=>/^JJAM_GPU_SUMS$/i.test(k)));
 }
 const snapshot=profile?.mode==='copy';
 const retain=profile?.mode==='retain';
 assert(retain?settings.retainUploads===true:!('retainUploads' in settings));
 assert.deepEqual(Object.keys(env).filter(k=>/^JJAM_LMB_RETAIN$/i.test(k)),retain?['JJAM_LMB_RETAIN']:[]);
 if(retain)assert.equal(env.JJAM_LMB_RETAIN,'1');
 assert(snapshot?settings.cardSnapshot===true:!('cardSnapshot' in settings));
 assert.deepEqual(Object.keys(env).filter(k=>/^JJAM_LMB_SNAPSHOT$/i.test(k)),snapshot?['JJAM_LMB_SNAPSHOT']:[]);
 if(snapshot)assert.equal(env.JJAM_LMB_SNAPSHOT,'1');
 if(profile){
   assert(settings.anchorMode==='Guard'&&settings.rtPace===false&&!('hostMap' in settings));
   const required={JJAM_RT_ANCHOR:'guard',JJAM_RT_PACE:'0',JJAM_RT_IDLE_STATS:'1',JJAM_RT_PRESSURE_IDLE:'0',
     LARP_VIEW_STRIPES:'1',LARP_D3D12_DRED:'1'};
   if(isNativeMode(profile.mode)){
     // Trial 48 also checks the full recipe and isolated QA fields without GPU timing.
     if(!fullRecipe(profile.mode))assert.deepEqual(settings,anchorRequest(profile.engine));
     assert(!('fsrTimes' in settings));
     Object.assign(required,{LARP_FRAME_RATE:'30',LARP_RT:'hardware',LARP_ULTRAWIDE:'1',LARP_FRAME_GENERATION:'off',
       LARP_RESOLUTION:'3840x2160',LARP_UPSCALER:'off',LARP_TEXTURE_DETAIL:'full',LARP_CARD_TIMES:groups?'1':'0',LARP_DRAW_SCALE:'1.15',
       LARP_JJAM_AF_FLOOR:'16',LARP_DEPTH_OF_FIELD:'0',LARP_NO_MODS:'1',JJAM_WATER_REPORT:'1'});
     assert(!Object.keys(env).some(k=>/^LARP_(?:FSR_PATH|UPSCALER_SCALE|GPU_TIMING|CAPTURE_FRAMES|CAPTURE_WORLD|SUBMIT_AHEAD)/i.test(k)));
   }else required.LARP_FSR_PATH=join(profile.runtime,'fsr');
   for(const [key,value] of Object.entries(required))assert.equal(env[key],value,key);
   assert(!Object.keys(env).some(k=>/^JJAM_LMB_HOST_MAP$/i.test(k)||(k!==k.toUpperCase()&&Object.hasOwn(required,k.toUpperCase()))));
 }else assert(!('anchorMode' in settings||'rtPace' in settings));
 if(settings.sha256===focusEngine){
   assertReleaseAllowed('play',settings.sha256,settings.hostMap);
   assert(focusModes.includes(settings.hostMap)&&env.JJAM_LMB_HOST_MAP===settings.hostMap&&env.LARP_VIEW_STRIPES==='1');
   assert.equal(env.LARP_FSR_PATH,join(focusPackage,'fsr'));
 }
 if(isMinute(settings.sha256)){
   assert(settings.minuteProtocol===1&&settings.tileLog===true);
   assert(gpuTimers?settings.tracePreset==='gpu-groups':!('tracePreset' in settings));
   assert(env.JJAM_QA_MINUTE==='1'&&env.JJAM_TILE_LOG==='1'&&env.JJAM_QA_PARKED==='v457'&&env.JJAM_QA_LOCAL==='1');
 }
 const diagnostic=settings.sha256===qEngine&&settings.tracePreset==='submission-plan';
 const keys=Object.keys(env).filter(k=>/^larp_send_as_prepared/i.test(k)).sort();
 assert(!('submissionSplit' in settings));
 assert.deepEqual(keys,diagnostic?['LARP_SEND_AS_PREPARED','LARP_SEND_AS_PREPARED_PARTS']:['LARP_SEND_AS_PREPARED']);
 assert.equal(env.LARP_SEND_AS_PREPARED,diagnostic?'report':'0');
 if(diagnostic)assert.equal(env.LARP_SEND_AS_PREPARED_PARTS,'2');
 assert.equal(env.LARP_ONE_QUEUE,'1');
 if(single)requireApproval27();
}
if(import.meta.main){
 const [op,arm,...extra]=process.argv.slice(2);assert(!extra.length);
 const titleFlags=['qs-title-play','qs-title-check'].includes(op);
 const profiled=['qs-plan-play','qs-plan-check'].includes(op)?'plan':['qs-trace-play','qs-trace-check'].includes(op);
 const drawn=['qs-drawn-play','qs-drawn-check'].includes(op);
 const minute=/^(anchor|copy|native|native-profile|native48|retain|profile|c56obs|qobserve|flight|triple|refit45|refit46|exact)-(?:deploy|verify|play|check)$/.exec(op)?.[1]??/^focus-(base|mix4|mix16|rotate16)-(?:deploy|verify|play|check)$/.exec(op)?.[1]??
   ['minute-deploy','minute-verify','minute-play','minute-check'].includes(op);
 const fsr=!isNativeMode(minute)&&(!!minute||op?.startsWith('qs-')),lab=!!minute||fsr||op?.startsWith('lmb-');
 const action=(minute||drawn||profiled||titleFlags)?op.slice(op.lastIndexOf('-')+1):fsr?op.slice(3):lab?op.slice(4):op;
 if(['deploy','verify'].includes(action))assert(!arm);
 console.log(JSON.stringify(['deploy','verify'].includes(action)?pack(action==='deploy',lab,fsr,minute):trial(action,arm,lab,fsr,titleFlags,profiled,drawn,minute)));
}
