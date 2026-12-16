// The normal FSR executable and the native guard are different builds.
// Never accept a request whose path, image hash or measured render route disagrees.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {configure,environment} from './diagnostic.mjs';
import {variants} from './vram-plan.mjs';
import {parseDrive} from './drive.mjs';
import {makeRun} from './vram-run.mjs';
import {ini} from './native-check.mjs';
import {sha} from './shadow-local.mjs';
import {reflectionArm,reflectionRequest} from './lmb-reflection43.mjs';
import {quality44Arm,quality44Request} from './lmb-quality44.mjs';

export const qEngine='CCD664BDDDD5E06C6F2C3CE64235585664CD8D00E860EDF6EF6F45D5C35CECCE';
export const qSource='5c1bfcd7f2e0b018fe6a5b9e7484a1c66161dc97a71449110f2a893f03aba7c5';
export const qPackage=join(base,'play-lmb-qs');
export const minuteEngine='CC1925D5DE47984ED1BACD90AE5A0791DB0F50B6A2B841748028A8F95E1B3C76';
export const minuteSource='d908ff755ce53ac1dadaff46db851f458beffe68bffc081c9811d46af553e263';
export const minutePackage=join(base,'play-lmb-minute');
export const focusEngine='E67669FE474C2F63BAF7CE3A41D5F50F73E85C05811FEE2A5F7BE2C8AC83D1CB';
export const focusSource='422280e335c22201f0a4350924602443f28a22bd43bddbb60999c473ac9f1f9f';
export const focusPackage=join(base,'play-lmb-focus');
export const anchorEngine='7C35B2CE37275AAE9536BDE10E477F0D926031BC00677B9556C8EDDD8BC07865';
export const anchorSource='51755f129d6b3bea60ba9ef05398f24b5b29a7fba761d48e569308681ef8dfa4';
export const anchorPackage=join(base,'play-lmb-anchor');
export const copyEngine='914F155C291F7EE5260DAADDCA9395A88C569B3DD1DA35F1AF9B8BD7E5E1F7C8';
export const copySource='aac2120120d32e1e3fd25480cc3097201c0cc3cbe0fa87f4908fd624d6e9261a';
export const copyPackage=join(base,'play-lmb-copy');
export const nativeEngine='EF88C84C19E202ABA16F11F57B3BF80B1D43A07B7033EB573E69D43F9D355FAF';
export const nativeSource='38fb5ffa73cbc4efc76fd9626cb24cf6314a4f480647b3bc6a01a85fd3bdac04';
export const nativePackage=join(base,'play-lmb-native');
export const nativeProfileEngine='6A2C5FFFC3ABECFC7A9E9186C46C83E3CA2FDCC5627650F0E3F6F7EC57A697FC';
export const nativeProfileSource='cba83cdf48d7f4851d0041f07ac06543a36265e6d6afd0d73232acfe2d90a28b';
export const nativeProfilePackage=join(base,'play-lmb-native-profile');
export const native48Engine='F2335B92ADFB033E65DCB9B29C0B07C1B2B6F4F6261B210EC566AFB503576459';
export const native48Source='8cd3b03d0af50e4ab67bd49b6f61d127a33064cf7be1e2c41e71d10d8c2f20c0';
export const native48Package=join(base,'play-lmb-native48');
export const native48Arm='lmb-pad-48';
export const retainEngine='29DAF666369584472490410ADEC950723129EB3B655AE684AD75A2278D422AEF';
export const retainSource='fbb771f3a5b16178e7c7ef51201cda11c9fddfb025041f00a2105fd29aaf3f7a';
export const retainPackage=join(base,'play-lmb-retain');
export const profileEngine='8F44CA7F0E522CCEC22D839FF67C4CCD66AFEEEE2070EC6D0BF0F7419670AF77';
export const profileSource='b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd';
export const profilePackage=join(base,'play-lmb-profile');
export const c56Engine='ACD30071C33F3338BAFD8B437FF9B7A31E4BB1B6E113375661009431000A1A9D';
export const c56Source='95dbd29da5d8329d900b0539eae9ed11a5ea94852eba4471271ca24c075a9141';
export const c56Package=join(base,'play-lmb-c56obs');
export const c56Arm='lmb-pad-36';
export const qobserveEngine='7B7A862A6F3BE6C4995CA789CE9EA0D6915D4A0DF6BEC5A039D906842818EDA7';
export const qobserveSource='c654a3f0fdf1f3485bb9ec87922cca439e59d40f905d4929a8cf62f31521e6aa';
export const qobservePackage=join(base,'play-lmb-qobserve');
export const qobserveArm='lmb-pad-39';
export const flightSource='3c92bd03aba0f185db3fd993d0339fff4b0e203b9355506750134e9acc024c7f';
export const flightEngine='664EFA88BA90D87BDCAD98F917FAE846EFDB129B492C0309CF32D44E89A3DF19';
export const flightPackage=join(base,'play-lmb-flight');
export const flightArm='lmb-pad-40';
export const tripleSource='f53c67d60439de3c5d9fa6182d84be6754c6d5cb6de070b14e3fbdc961b0b3b3';
export const tripleEngine='5F81F194BFA0D359B9B59875217C51394C1A80452157739800B5C0ACAB78BD7A';
export const triplePackage=join(base,'play-lmb-triple');
export const tripleArm='lmb-pad-41', tripleRepeat='lmb-pad-42';
export const refitEngine='362A8286E7DE3B43CE0E86D990AC1D64C0199FCC2319A446FBC3D9795EBC867F';
export const refitSource='a1c092269cd252e4e30b09cf5f7a245fd40d292674e22a7abd6d646927d4997f';
export const refitPackage=join(base,'play-lmb-refit45');
export const refitArm='lmb-pad-45';
export const scratchArm='lmb-pad-46';
export const unprofiledArm='lmb-pad-47';
export const heapGapArm='lmb-pad-49';
export const scratchEngine='84BD83E7F7D52D65671E646E52BAC5A0A4D9C7C0707AD58A07632B01BDB30853';
export const scratchSource='c84fdb8b117c170f48e986acd015ca84fd74331a0aa89e3bad30af29587b6c1b';
export const scratchPackage=join(base,'play-lmb-refit46');
const isTriple=id=>id===tripleArm||id===tripleRepeat||id===reflectionArm||id===quality44Arm;
export const exactEngine='1276C55058AEF145B74FD1ABD7D4210677A44B291074077B53CF97154D3786AA';
export const exactSource='088fd677ff291fc6bf2990840438181a4e46089ec5abb48b31ddff70f5049e53';
export const exactPackage=join(base,'play-lmb-exact');
const groupTiming=Object.freeze({LARP_CARD_TIMES:'1',JJAM_GPU_SUMS:'1'});
const refitTiming=Object.freeze({...groupTiming,JJAM_RT_REFIT_READY:'1'});
const scratchTiming=Object.freeze({...refitTiming,JJAM_RT_REFIT_SCRATCH:'1'});
const native48Refit=Object.freeze({JJAM_RT_REFIT_READY:'1',JJAM_RT_REFIT_SCRATCH:'1'});
const heapGapBytes='4096';
function heapGapRequest(control){
 assert.equal(control.sha256,scratchEngine,'trial 49 requires the pinned trial 46 executable');
 assert(control.cardTimes&&control.fsrTimes&&control.tracePreset==='gpu-groups');
 return {...control,memory:{...control.memory,LARP_HEAP_GAP:heapGapBytes}};
}
export function assertHeapGap(id,values){
 const keys=Object.keys(values).filter(k=>/^LARP_HEAP_GAP$/i.test(k));
 assert.deepEqual(keys,id===heapGapArm?['LARP_HEAP_GAP']:[],'heap gap override is reserved for trial 49');
 if(id===heapGapArm)assert.equal(values.LARP_HEAP_GAP,heapGapBytes);
}
// A single follow-up uses the same binary and inputs, without GPU timestamps.
// This is a trial selection, not a different engine or a global runtime toggle.
export function isUnprofiled(id,engine){
 if(id!==unprofiledArm)return false;
 assert.equal(engine,scratchEngine,'trial 47 requires the pinned trial 46 executable');
 return true;
}
function withoutGpuTiming({JJAM_GPU_SUMS,...rest}){
 assert.equal(JJAM_GPU_SUMS,'1');
 assert.equal(rest.LARP_CARD_TIMES,'1');
 return {...rest,LARP_CARD_TIMES:'0'};
}
function unprofiledRequest({tracePreset,memory,...rest}){
 assert.equal(tracePreset,'gpu-groups');
 assert(rest.cardTimes===true&&rest.fsrTimes===true);
 return {...rest,cardTimes:false,fsrTimes:false,memory:withoutGpuTiming(memory)};
}
const exactTiming=Object.freeze({...groupTiming,JJAM_LMB_ZERO_PRODUCT:'1'});
export const timedGroups=mode=>mode==='profile'||mode==='c56obs'||mode==='qobserve'||mode==='flight'||mode==='triple'||mode==='refit45'||mode==='refit46'||mode==='exact'||mode==='native-profile';
export const isNativeMode=mode=>mode==='native'||mode==='native-profile'||mode==='native48';
export const anchorProfiles=Object.freeze([
 Object.freeze({mode:'exact',engine:exactEngine,source:exactSource,runtime:exactPackage,stage:'zero-product'}),
 Object.freeze({mode:'profile',engine:profileEngine,source:profileSource,runtime:profilePackage,stage:'timed-graphics'}),
 Object.freeze({mode:'c56obs',engine:c56Engine,source:c56Source,runtime:c56Package,stage:'c56obs'}),
 Object.freeze({mode:'refit46',engine:scratchEngine,source:scratchSource,runtime:scratchPackage,stage:'refit46'}),
 Object.freeze({mode:'refit45',engine:refitEngine,source:refitSource,runtime:refitPackage,stage:'refit45'}),
 Object.freeze({mode:'triple',engine:tripleEngine,source:tripleSource,runtime:triplePackage,stage:'triple'}),
 Object.freeze({mode:'flight',engine:flightEngine,source:flightSource,runtime:flightPackage,stage:'flight'}),
 Object.freeze({mode:'qobserve',engine:qobserveEngine,source:qobserveSource,runtime:qobservePackage,stage:'qobserve'}),
 Object.freeze({mode:'retain',engine:retainEngine,source:retainSource,runtime:retainPackage,stage:'retain-quality'}),
 Object.freeze({mode:'native',engine:nativeEngine,source:nativeSource,runtime:nativePackage,stage:'native-minute'}),
 Object.freeze({mode:'native-profile',engine:nativeProfileEngine,source:nativeProfileSource,runtime:nativeProfilePackage,stage:'native-profile'}),
 Object.freeze({mode:'native48',engine:native48Engine,source:native48Source,runtime:native48Package,stage:'native48'}),
 Object.freeze({mode:'anchor',engine:anchorEngine,source:anchorSource,runtime:anchorPackage,stage:'anchor-quality'}),
 Object.freeze({mode:'copy',engine:copyEngine,source:copySource,runtime:copyPackage,stage:'snapshot-copy'})
]);
assert.equal(new Set(anchorProfiles.map(x=>x.engine)).size,anchorProfiles.length,'ambiguous anchor build');
export const byEngine=hash=>anchorProfiles.find(x=>x.engine===hash&&/^[A-F0-9]{64}$/.test(hash)&&/^[a-f0-9]{64}$/.test(x.source));
export const byMode=name=>anchorProfiles.find(x=>x.mode===name);
// Keep the candidate on its own test slot and reject unpinned binaries before preparation.
export function assertC56Route(id,mode){
 assert.equal(id===c56Arm,mode==='c56obs','C56 observation requires trial 36');
 if(id===c56Arm)assert.equal(byEngine(c56Engine),byMode('c56obs'),'C56 build is not pinned');
}
export function assertQobserveRoute(id,mode){
 assert.equal(id===qobserveArm,mode==='qobserve','qobserve requires trial 39');
 if(id===qobserveArm)assert.equal(byEngine(qobserveEngine),byMode('qobserve'),'qobserve build is not pinned');
}
export function assertFlightRoute(id,mode){
 assert.equal(id===flightArm,mode==='flight','flight recorder requires trial 40');
 if(id===flightArm)assert.equal(byEngine(flightEngine),byMode('flight'),'flight recorder is not pinned');
}
export function assertTripleRoute(id,mode){
 assert.equal(isTriple(id),mode==='triple','triple recorder requires trial 41 through 44');
 if(isTriple(id))assert.equal(byEngine(tripleEngine),byMode('triple'),'triple recorder is not pinned');
}
function assertRefitRoute(id,mode){
 const scratch=id===scratchArm||id===unprofiledArm||id===heapGapArm;
 assert.equal(scratch,mode==='refit46','scratch fallback requires trial 46, 47 or 49');
 if(scratch)assert.equal(byEngine(scratchEngine),byMode('refit46'),'scratch build is not pinned');
 assert.equal(id===refitArm,mode==='refit45','refit requires trial 45');
 if(id===refitArm)assert.equal(byEngine(refitEngine),byMode('refit45'),'refit build is not pinned');
}
function assertNative48Route(id,mode){
 assert.equal(id===native48Arm,mode==='native48','native48 requires trial 48');
 if(id===native48Arm)assert.equal(byEngine(native48Engine),byMode('native48'),'native48 build is not pinned');
}
export function assertObserverRoute(id,mode){
 assertNative48Route(id,mode);
 assertRefitRoute(id,mode);
 assertFlightRoute(id,mode);
 assertTripleRoute(id,mode);
 assertC56Route(id,mode);
 assertQobserveRoute(id,mode);
}
// Pin each startup-only variant to its own full input inventory.
function requireObserverControl(req,balance,engine,source){
 const control=read(join(base,'reports/vram/lmb-pilot/input-pad-29.json'));
 assert.equal(sha(control),'84c3f55bb6148b2c8ef354a4aba572b0a0d8503491b7134078662b7dd2d0ae89');
 const prior=JSON.parse(control),files=read(join(profilePackage,'files.json'));
 assert.equal(sha(files),prior.verified.manifest);
 const manifest=sha(JSON.stringify({...JSON.parse(files),'Jjamppong.exe':engine},null,2)+'\n');
 const variant=balance===scratchArm?{...reflectionRequest,memory:{...prior.memory,...scratchTiming}}:
   balance===refitArm?{...reflectionRequest,memory:{...prior.memory,...refitTiming}}:
   balance===quality44Arm?quality44Request:balance===reflectionArm?reflectionRequest:{};
 assert.deepEqual(req,{...prior,balance,sha256:engine,...variant,
   verified:{...prior.verified,engine,source,manifest}},balance.slice(-2)+' requires its pinned Quality input');
 return true;
}
export function validateC56(req){
 assertC56Route(req.balance,byEngine(req.sha256)?.mode);
 return req.balance===c56Arm&&requireObserverControl(req,c56Arm,c56Engine,c56Source);
}
export function validateFlight(req){
 assertFlightRoute(req.balance,byEngine(req.sha256)?.mode);
 return req.balance===flightArm&&requireObserverControl(req,flightArm,flightEngine,flightSource);
}
export function validateRefit(req){
 assertRefitRoute(req.balance,byEngine(req.sha256)?.mode);
 assertHeapGap(req.balance,req.memory??{});
 if(isUnprofiled(req.balance,req.sha256)||req.balance===heapGapArm){
   const raw=read(join(base,'reports/vram/lmb-pilot/input-pad-46.json'));
   assert.equal(sha(raw),'54108e815cfed7fa46d4ee7ce210993c511d442a106b1a0f921698d7dc2820dc');
   const prior=JSON.parse(raw);
   requireObserverControl(prior,scratchArm,scratchEngine,scratchSource);
   if(req.balance===heapGapArm)
     assert.deepEqual(req,{...heapGapRequest(prior),balance:heapGapArm},'trial 49 may only change the heap gap');
   else assert.deepEqual(req,{...unprofiledRequest(prior),balance:unprofiledArm},'trial 47 may only disable GPU timing');
   return true;
 }
 if(req.balance===scratchArm)return requireObserverControl(req,scratchArm,scratchEngine,scratchSource);
 return req.balance===refitArm&&requireObserverControl(req,refitArm,refitEngine,refitSource);
}
export function validateNative48(req){
 assertNative48Route(req.balance,byEngine(req.sha256)?.mode);
 if(req.balance!==native48Arm)return false;
 const raw=read(join(base,'reports/vram/lmb-pilot/input-pad-19.json'));
 assert.equal(sha(raw),'ba969e619adade08e5d63104db3d4558ad019acb089e30731660307631b48006');
 const prior=JSON.parse(raw),files=read(join(nativePackage,'files.json'));
 assert.equal(sha(files),prior.verified.manifest);
 const manifest=sha(JSON.stringify({...JSON.parse(files),'Jjamppong.exe':native48Engine},null,2)+'\n');
 assert.deepEqual(req,{...prior,balance:native48Arm,sha256:native48Engine,
   memory:{...prior.memory,...native48Refit},
   verified:{...prior.verified,engine:native48Engine,source:native48Source,manifest}},
   'trial 48 requires the pinned native 19 input with both refit switches');
 return true;
}
export function validateTriple(req){
 assertTripleRoute(req.balance,byEngine(req.sha256)?.mode);
 return isTriple(req.balance)&&requireObserverControl(req,req.balance,tripleEngine,tripleSource);
}
export function validateQobserve(req){
 assertQobserveRoute(req.balance,byEngine(req.sha256)?.mode);
 return req.balance===qobserveArm&&requireObserverControl(req,qobserveArm,qobserveEngine,qobserveSource);
}
export const isMinute=hash=>hash===minuteEngine||hash===focusEngine||!!byEngine(hash);
export const isNativeMinute=hash=>isNativeMode(byEngine(hash)?.mode);
export const isQuality=hash=>hash===qEngine||(isMinute(hash)&&!isNativeMinute(hash));
export const focusModes=['base','mix4','mix16','rotate16'];
// Keep idle reclamation unchanged while measuring explicit RT ownership.
export function anchorRequest(engine=anchorEngine,id){
 assert(byEngine(engine));
 if(id!==undefined)assertNative48Route(id,byEngine(engine).mode);
 if(isUnprofiled(id,engine))return unprofiledRequest(anchorRequest(engine));
 if(id===heapGapArm)return heapGapRequest(anchorRequest(engine));
 if(isNativeMinute(engine)){
   const baseline={...configure('taau',engine),cardTimes:false,guardProfile:true,
     requiredExtent:'3840x2160',requiredPages:32768,memory:variants('native').control,nativeIniSha256:sha(ini),
     minuteProtocol:1,tileLog:true,anchorMode:'Guard',rtPace:false};
   if(engine===native48Engine)return {...baseline,memory:{...baseline.memory,...native48Refit}};
   return engine===nativeProfileEngine?{...baseline,cardTimes:true,tracePreset:'gpu-groups',
     memory:{...baseline.memory,...groupTiming}}:baseline;
 }
 const baseline={...minuteRequest(),sha256:engine,anchorMode:'Guard',rtPace:false};
 if(engine===profileEngine||engine===c56Engine||engine===qobserveEngine||engine===flightEngine||engine===tripleEngine||engine===refitEngine||engine===scratchEngine||engine===exactEngine)return {...baseline,cardTimes:true,fsrTimes:true,thinTraceMs:0,tracePreset:'gpu-groups',
   memory:{...baseline.memory,...(engine===exactEngine?exactTiming:engine===refitEngine?refitTiming:engine===scratchEngine?scratchTiming:groupTiming)}};
 return {...baseline,...(engine===copyEngine?{cardSnapshot:true}:{}),
    ...(engine===retainEngine?{retainUploads:true}:{})};
}
export function anchorEnv(paths,parent={},engine=anchorEngine,id){
 const profile=byEngine(engine);
 assert(profile);
 if(id!==undefined)assertNative48Route(id,profile.mode);
 if(id===heapGapArm){
   assertRefitRoute(id,profile.mode);
   const env=anchorEnv(paths,parent,engine);
   assertHeapGap(scratchArm,env);
   return {...env,LARP_HEAP_GAP:heapGapBytes};
 }
 if(isUnprofiled(id,engine)){
   const env=withoutGpuTiming(anchorEnv(paths,parent,engine));
   // The pinned host defaults to a positive 65 ms hitch threshold. Do not
   // disable the separate water interval, or pass even LARP_GPU_TIMING=0.
   assert(!Object.keys(env).some(k=>/^(LARP_HITCH_MS|LARP_GPU_TIMING|JJAM_GPU_SUMS)$/i.test(k)));
   return env;
 }
 const native=isNativeMinute(engine);
 const env=native?{...makeRun('control',paths,parent),JJAM_WATER_REPORT:'1',JJAM_TILE_LOG:'1'}:minuteEnv(paths,parent);
 if(profile.mode==='native48'){
   assert.equal(env.LARP_CARD_TIMES,'0');
   assert(!Object.keys(env).some(k=>/^(LARP_HITCH_MS|LARP_GPU_TIMING|JJAM_GPU_SUMS)$/i.test(k)));
   Object.assign(env,native48Refit);
 }
 assert(!Object.keys(env).some(k=>/^LARP_CAPTURE_(FRAMES|WORLD)/i.test(k)));
 for(const k of Object.keys(env))if(/^(JJAM_RT_(ANCHOR|PACE|IDLE_STATS|PRESSURE_IDLE)|JJAM_LMB_HOST_MAP|LARP_VIEW_STRIPES|LARP_D3D12_DRED)$/i.test(k))delete env[k];
 return {...env,...(native?{}:{LARP_FSR_PATH:join(profile.runtime,'fsr')}),JJAM_RT_ANCHOR:'guard',JJAM_RT_PACE:'0',
   ...(profile.mode==='exact'?exactTiming:profile.mode==='refit45'?refitTiming:profile.mode==='refit46'?scratchTiming:timedGroups(profile.mode)?groupTiming:{}),
   ...(profile.mode==='copy'?{JJAM_LMB_SNAPSHOT:'1'}:{}),
   ...(profile.mode==='retain'?{JJAM_LMB_RETAIN:'1'}:{}),
   JJAM_RT_IDLE_STATS:'1',JJAM_RT_PRESSURE_IDLE:'0',LARP_VIEW_STRIPES:'1',LARP_D3D12_DRED:'1'};
}
export function focusRequest(map){
 assert(focusModes.includes(map)&&/^[A-F0-9]{64}$/.test(focusEngine));
 return {...minuteRequest(),sha256:focusEngine,hostMap:map};
}
export function focusEnv(paths,parent,map){
 focusRequest(map);
 const env=minuteEnv(paths,parent);
 for(const k of Object.keys(env))if(/^(JJAM_LMB_HOST_MAP|LARP_VIEW_STRIPES)$/i.test(k))delete env[k];
 return {...env,LARP_FSR_PATH:join(focusPackage,'fsr'),LARP_VIEW_STRIPES:'1',JJAM_LMB_HOST_MAP:map};
}
export function minuteRequest(){
 assert(/^[A-F0-9]{64}$/.test(minuteEngine));
 return {...qualityRequest(),sha256:minuteEngine,minuteProtocol:1,tileLog:true};
}
export function minuteEnv(paths,parent={}){
 const env=qualityEnv(paths,parent);
 assert(!Object.keys(env).some(k=>/^LARP_CAPTURE_(FRAMES|WORLD)/i.test(k)));
 return {...env,LARP_FSR_PATH:join(minutePackage,'fsr'),JJAM_TILE_LOG:'1'};
}
// Bind the measured, read-only prior-draw input to just its paired trial.
export function drawnArm(arm,lab,fsr,titleFlags,profiled,drawn){
 assert.equal(typeof drawn,'boolean');
 assert.equal(drawn,lab&&arm==='pad-10','reserved cache trial');
 assert(!drawn||(fsr&&!titleFlags&&!profiled));
 return drawn;
}
export function qualityRequest(titleFlags=false,profiled=false){
 assert.equal(typeof titleFlags,'boolean');
 assert([false,true,'plan'].includes(profiled));
 assert(!(titleFlags&&profiled));
 const trace=profiled===true,plan=profiled==='plan';
 assert(/^[A-F0-9]{64}$/.test(qEngine));
 return {...configure('timing',qEngine),cardTimes:trace,fsrTimes:trace,guardProfile:false,thinTraceMs:trace?5:0,
   ...(trace?{tracePreset:'card-lists'}:plan?{tracePreset:'submission-plan'}:{}),
   ...(titleFlags?{rtBuildFlags:'title'}:{}),
   requiredExtent:'2560x1440',memory:{...variants('quality').control,LARP_CARD_TIMES:trace?'1':'0',
    ...(plan?{LARP_SEND_AS_PREPARED:'report',LARP_SEND_AS_PREPARED_PARTS:'2'}:{})}};
}
export function qualityEnv(paths,parent={},titleFlags=false,profiled=false){
 const clean=Object.fromEntries(Object.entries(parent).filter(([k])=>!/^VICTORY_/i.test(k)));
 const env=environment(clean,'timing',qEngine,paths);
 const req=qualityRequest(titleFlags,profiled);
 Object.assign(env,req.memory,{LARP_THIN_TRACE_MS:String(req.thinTraceMs),LARP_FSR_PATH:join(qPackage,'fsr'),
   LARP_SHADER_REPLACE:join(base,'variants','cone'),JJAM_WATER_REPORT:'1'});
 assert(!Object.hasOwn(env,'LARP_RT_FAST_TRACE'));
 if(titleFlags)env.LARP_RT_FAST_TRACE='0';
 for(const [k,v] of Object.entries({LARP_FRAME_RATE:'60',LARP_RT:'hardware',LARP_FRAME_GENERATION:'off',
   LARP_UPSCALER:'fsr',LARP_UPSCALER_SCALE:String(2/3),LARP_ULTRAWIDE:'0',LARP_CARD_TIMES:req.cardTimes?'1':'0',
   LARP_ONE_QUEUE:'1',LARP_NO_MODS:'1',LARP_SEND_AS_PREPARED:profiled==='plan'?'report':'0',LARP_DRAW_SCALE:'1.15',
   LARP_JJAM_AF_FLOOR:'16',LARP_DEPTH_OF_FIELD:'0',LARP_TEXTURE_DETAIL:'full',LARP_RESOLUTION:'3840x2160'}))
   assert.equal(env[k],v,k);
 assert(!Object.keys(env).some(k=>/^(?:VICTORY_|JJAM_QA_|LARP_(?:SHADER_PROFILES|GPU_TIMING|SUBMIT_AHEAD))/i.test(k)));
 return env;
}
export function qualityProof(log){
 const world=parseDrive(log).renderReady;
 const seen=[];
 const rows=log.split(/\r?\n/);rows.pop();
 for(const s of rows){
   if(s.includes('larp_gpu::host::sendprep:'))assert(!/mode="1"|LARP_SEND_AS_PREPARED=1|(?:order_violations|sent_with_unsent_dependency|unmatched)(?:=[1-9]|:)/.test(s),'submission validation failed');
   assert(!/native guard:|FSR: .*(?:failed|failure)|Jjamppong presentation route .*(?:generated_each=[1-9]|running=true|requested=[1-9]|xefg=true|dlssfg_presented=true)|host ray tracing: off\b/i.test(s),'conflicting render route');
   if(!s.includes('Jjamppong FSR dispatch'))continue;
   const m=/^(\S+Z)\s+INFO\s+larp_gpu::fsr: Jjamppong FSR dispatch render_w=2560 render_h=1440 output_w=3840 output_h=2160 sharpness=([\d.]+)$/.exec(s);
   assert(m&&Number.isFinite(Date.parse(m[1]))&&Math.abs(+m[2]-.2)<.001,'unexpected FSR dispatch');
   if(world&&Date.parse(m[1])>=Date.parse(world.at))seen.push(m[1]);
 }
 return seen;
}
