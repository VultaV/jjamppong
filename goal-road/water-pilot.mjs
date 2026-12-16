// Commands are consumed by the test build's GameInput source. No desktop keys,
// timers for menu selection, or global controller emulation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,relative,basename,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {base,read,pathCheck,fresh} from './vram-package.mjs';
import {hash,playerHash} from './launch.mjs';
import {engine as waterEngine,pilotEngine,pilotPackage} from './water-run.mjs';
import {report as pilotReport} from './lmb-input.mjs';
import {pilotRuntime} from './lmb-storage.mjs';
import {livePadLog,capturePadFrame,actions} from './atlas-pad.mjs';
import {nextStep,result,records} from './pad.mjs';
import {parseDrive} from './drive.mjs';
import {guardFile} from '../goal-pace/guard.mjs';
import {prepareIdle} from './idle-scene.mjs';
import {qEngine,qPackage,qualityProof,qualityRequest} from './pilot-quality.mjs';
import {byEngine,anchorRequest,isNativeMinute,isUnprofiled,timedGroups} from './pilot-quality.mjs';
import {isQuality,isMinute,minuteSource,minutePackage,minuteRequest,focusEngine,focusPackage,focusSource,focusRequest} from './pilot-quality.mjs';
import {exclusive} from './pilot-state.mjs';
import {validate27} from './lmb-27-arm.mjs';
import {validate28} from './lmb-28-arm.mjs';
import {validate31} from './lmb-31-arm.mjs';
import {validate33} from './lmb-33-arm.mjs';
import {validatePool,rejectFailedPool} from './lmb-pool-arm.mjs';
import {validateShift} from './lmb-shift-arm.mjs';
import {validateMask} from './lmb-mask-arm.mjs';
import {validateMaterial} from './lmb-material-arm.mjs';
import {validateC56,validateQobserve,validateFlight,validateTriple,validateRefit,validateNative48} from './pilot-quality.mjs';
export function target(name){
  assert(typeof name==='string'&&/^(lmb-)?pad-[1-9][0-9]?$/.test(name));
  const lab=name.startsWith('lmb-');
  return {arm:lab?name.slice(4):name,lab,engine:lab?pilotEngine:waterEngine,
    runtime:lab?pilotRuntime(name.slice(4)):join(base,'play-water'),report:lab?pilotReport:join(base,'reports/vram/water')};
}
export const allowed=Object.freeze(['player',...actions]);
const wakeAction=a=>a==='wake'||a==='nudge';
const allowedFor=(a,lab)=>lab===true
  ?wakeAction(a)||['player','pan-left','pan-right','tilt-up','tilt-down'].includes(a)
  :allowed.includes(a);
const fault=/0x887a00(?:0[567]|20)|device removed:|host GPU (failure|device removed)|exceeded LARP_CARD_WAIT_BOUND_S|GPU page fault|page fault at GPU address|DXGI_ERROR_DEVICE_(REMOVED|HUNG|RESET)|panicked at|Jjamppong QA stopped/i;
const exists=f=>!!fs.lstatSync(f,{throwIfNoEntry:false});
const json=f=>JSON.parse(read(f));
const commandName=n=>'step-'+String(n).padStart(3,'0')+'.txt';
export function validate(name,req){
  const {arm,engine,lab}=target(name);
  assert(/^[0-9A-F]{64}$/.test(engine));
  assert(req.balance===(lab?'lmb-':'water-')+arm&&req.qaPad===true&&req.qaDrive===false&&req.playerHash===playerHash);
  validate27(req);
  validate28(req);
  validate31(req);
  validate33(req);
  validatePool(req);
  validateShift(req);
  validateMask(req);
  validateMaterial(req);
  validateC56(req);
  validateQobserve(req);
  validateFlight(req);
  validateTriple(req);
  validateRefit(req);
  validateNative48(req);
  if(lab)assert(req.isolatedPad===true&&req.lmbReport===true);
  assert(req.rt==='hardware'&&req.fg===false&&req.capture===true);
  assert(!('submissionSplit' in req),'retired after GPU fault');
  if(lab&&arm==='pad-10'){
    assert(req.sha256===qEngine&&!('tracePreset' in req)&&!('rtBuildFlags' in req));
    assert.equal(req.drawnReceipt,hash(read(join(pilotReport,'drawn-pad-10.json'))));
  }else assert(!('drawnReceipt' in req));
  const timed=isMinute(req.sha256),focus=req.sha256===focusEngine;
  const anchor=byEngine(req.sha256);
  const groups=timedGroups(anchor?.mode)&&!isUnprofiled(req.balance,req.sha256);
  if(anchor?.mode!=='exact')assert(!Object.keys(req.memory??{}).some(k=>/^JJAM_LMB_ZERO_PRODUCT$/i.test(k)));
  if(lab&&arm==='pad-22'&&anchor?.mode==='profile'){
    assert.equal(req.zeroProduct,'7cf98cc60871dfa89d7bdc323651dae173a7cc53d44cc31ac4bf88f278ffcef9','22 shader manifest mismatch');
  }else if(lab&&arm==='pad-23'&&anchor?.mode==='profile'){
    assert.equal(req.zeroProduct,'34e2234600a123a055289bce4b27a72d8301a8af45326c28b2c882c74d3977fa','23 shader manifest mismatch');
  }else assert(!('zeroProduct' in req),'unrelated shader experiment');
  if(lab&&arm==='pad-25'&&anchor?.mode==='profile'){
    assert.equal(req.quadReuse,'7f4c523522bcfae4242e243e6a51f007948eb1f23521a200c611060dd0dbf096','25 quad manifest mismatch');
  }else assert(!('quadReuse' in req),'unrelated quad experiment');
  if(lab&&arm==='pad-26'&&anchor?.mode==='profile'){
    assert.equal(req.sharedHit,'a1b59219f4ada89000e6d6f20e24b725d1c856323e0d9749ba68e912e5351b5e','26 hit manifest mismatch');
  }else assert(!('sharedHit' in req),'unrelated shadow experiment');
  if(anchor?.mode!=='copy')assert(!('cardSnapshot' in req));
  if(anchor?.mode!=='retain')assert(!('retainUploads' in req));
  if(!anchor)assert(!('anchorMode' in req||'rtPace' in req));
  if(!focus)assert(!Object.hasOwn(req,'hostMap'));
  if(timed){
    assert(lab&&req.verified?.source===(anchor?.source??(focus?focusSource:minuteSource))&&req.parkedFixture==='v457');
    assert(!('rtBuildFlags' in req||'drawnReceipt' in req));
    assert(groups?req.tracePreset==='gpu-groups':!('tracePreset' in req));
  }else assert(!('minuteProtocol' in req||'tileLog' in req));
  if(lab&&isNativeMinute(req.sha256)){
    assert(!('fsrTimes' in req),'unexpected FSR timing on the native route');
    assert(timed&&!isQuality(req.sha256));
    assert(req.verified?.engine===req.sha256&&req.waterReport===true);
    assert(req.mode==='off'&&req.cap===30&&req.profile==='4k30'&&req.scale===null&&req.guardProfile===true);
    assert(req.requiredExtent==='3840x2160'&&req.requiredPages===32768);
    for(const [key,value] of Object.entries(anchorRequest(req.sha256,req.balance))){
      if(!['balance','qaPad'].includes(key))assert.deepEqual(req[key],value,key);
    }
  }else if(lab&&isQuality(req.sha256)){
    assert(!('rtBuildFlags' in req)||req.rtBuildFlags==='title');
    assert(groups||!('tracePreset' in req)||['card-lists','submission-plan'].includes(req.tracePreset));
    const profiling=req.tracePreset==='submission-plan'?'plan':req.tracePreset==='card-lists';
    for(const [key,value] of Object.entries(anchor?anchorRequest(req.sha256,req.balance):focus?focusRequest(req.hostMap):timed?minuteRequest():qualityRequest(req.rtBuildFlags==='title',profiling))){
      if(!['balance','qaPad'].includes(key))assert.deepEqual(req[key],value,key);
    }
    assert(req.verified?.engine===req.sha256&&req.waterReport===true&&!('requiredPages' in req));
  }else{
    assert(req.sha256===engine&&req.mode==='off'&&req.cap===30&&!('tracePreset' in req));
    if(lab)assert(req.profile==='4k30'&&req.scale===null);
  }
  assert.deepEqual(req.output,[3840,2160]);
}
// Live logs may end in a partial write. Only a complete, post-ready native
// draw and a native present qualify for a camera action. Fail on any route
// conflict even when an earlier draw was valid.
export function nativeProof(log){
  const ready=parseDrive(log).renderReady,seen=[];
  const lines=log.split(/\r?\n/);lines.pop();
  let pages=false,capacity=false,upscaler=false,rt=false,present=false;
  for(const line of lines){
    if(line.includes('larp_gpu::host::sendprep:'))assert(!/mode="1"|LARP_SEND_AS_PREPARED=1|(?:order_violations|sent_with_unsent_dependency|unmatched)(?:=[1-9]|:)/.test(line),'submission validation failed');
    assert(!/Jjamppong FSR dispatch|host ray tracing: off\b/i.test(line),'conflicting native route');
    if(line.includes('uw: native guard')){
      assert.equal(line,'uw: native guard verified pages=32768 references=4 scale=1.0');
      pages=true;
    }else if(line.includes('native guard:')){
      assert.equal(line,'native guard: capacities verified before title start');
      capacity=true;
    }else if(line.includes('Jjamppong upscaler route')){
      assert(line.endsWith('Jjamppong upscaler route picked=6 answered=6 layer_wanted=false'),'unexpected native upscaler');
      upscaler=true;
    }else if(line.includes('larp_gpu::rt: host ray tracing: on,'))rt=true;
    else if(line.includes('Jjamppong presentation route')){
      const p=/^(\S+Z)\s+INFO\s+larp_gpu::host: Jjamppong presentation route frame=\d+ scene_w=3840 scene_h=2160 swap_w=3840 swap_h=2160 requested=0 generated_each=0 running=false xefg_requested=false xefg=false dlssfg_presented=false$/.exec(line);
      assert(p&&Number.isFinite(Date.parse(p[1])),'unexpected native presentation route');
      if(ready&&Date.parse(p[1])>=Date.parse(ready.at))present=true;
    }else if(line.includes('Jjamppong MRT candidate')){
      const m=/^(\S+Z)\s+INFO\s+larp_gpu::draw: Jjamppong MRT candidate present_counter=\d+ .*? color_w=3840 color_h=2160 depth_w=3840 depth_h=2160\b.*? swap_w=3840 swap_h=2160\b/.exec(line);
      if(m&&ready&&Date.parse(m[1])>=Date.parse(ready.at))seen.push(m[1]);
    }
  }
  return pages&&capacity&&upscaler&&rt&&present?seen:[];
}
function session(id){
  const {arm,lab,engine,runtime,report}=target(id);
  const start=json(join(runtime,'tests',arm,'started.json'));
  const path=resolve(runtime,start.run),name=basename(path);
  const fsr=lab&&isQuality(start.sha256);
  const native=lab&&isNativeMinute(start.sha256);
  assert(path===join(runtime,'logs',name)&&relative(runtime,path)===start.run&&start.mode===(lab?'lmb-':'water-')+arm&&(fsr||native||start.sha256===engine));
  assert(/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-4k(30|60)-(water|lmb)-pad-[1-9]\d?$/.test(name)&&name.endsWith((fsr?'-4k60-':'-4k30-')+start.mode));
  const frames=join(path,'frames'),bench=join(frames,'bench');
  pathCheck(bench);
  const request=read(join(path,'request.json')).toString(),req=JSON.parse(request);
  validate(id,req);
  assert.equal(req.sha256,start.sha256);
  if(lab)assert(req.parkedFixture==='v457'&&req.slots.SARC0015==='v457');
  assert.deepEqual(req,json(join(report,'input-'+arm+'.json')));
  const pkg=byEngine(req.sha256)?.runtime??(req.sha256===focusEngine?focusPackage:isMinute(req.sha256)?minutePackage:fsr?qPackage:lab?pilotPackage:runtime);
  assert.equal(hash(read(join(pkg,'Jjamppong.exe'))).toUpperCase(),start.sha256);
  assert.equal(hash(read(join(bench,'player.png'))),playerHash);
  assert(!exists(join(path,'exit.json')),'trial already closed');
  return {name,path,frames,bench,request,lab,report,fsr,native,err:join(path,'play.log.err'),times:join(path,'frametimes.us'),stop:join(bench,'stop'),hash,playerHash};
}
// Unlike an interrupted release, an explicit 'unfocused' refusal cannot have
// touched the pad. Keep that evidence and the real sequence numbers intact.
export function plan(log,steps,action,lab=false){
  assert(allowedFor(action,lab));
  const {rows,tail}=records(log);
  if(!lab&&!rows.some(r=>r.startsWith('refused ')))return nextStep(log,steps,action);
  assert(!tail.includes('Jjamppong QA ')&&rows.shift()==='pad ready'&&steps.length<96);
  assert(!fault.test(log));
  let previous=0,refusals=0,delivered=0;
  const completed=[];
  function order(op){
    if(op==='player')assert(!delivered&&refusals<3);
    else if(op==='wake')assert.deepEqual(completed,['player']);
    else if(op==='nudge')assert.deepEqual(completed,['player','wake']);
    else if(lab)assert.equal(completed[0],'player');
  }
  for(const [i,t] of steps.entries()){
    const m=/^([1-9]\d*) ([a-z-]+)\n$/.exec(t),seq=i+1;
    assert(m&&Number.isSafeInteger(+m[1])&&+m[1]>previous&&allowedFor(m[2],lab));
    const id=+m[1],op=m[2];
    const denied=/^refused seq=([1-9]\d?) frame=([1-9]\d*) reason="(unfocused|idle_short)"$/.exec(rows[0]);
    if(denied){
      assert(+denied[1]===seq&&+denied[2]>=id&&+denied[2]-id<=30&&++refusals<=3);
      assert(!delivered&&op==='player');
      rows.shift();
    }else{
      order(op);
      assert(rows[0]?.startsWith('started seq='+seq+' ')&&rows[1]?.startsWith('released seq='+seq+' '));
      assert.equal(result(log,seq,op,id),'released');
      rows.splice(0,2);delivered++;completed.push(op);
    }
    previous=id;
  }
  assert(!rows.length&&(lab||refusals>0));
  order(action);
  if(action!=='player')assert(delivered>0);
  return {seq:steps.length+1,previous};
}
export function permit(action,log,steps,a,b,lab=false,now=Date.now()){
  const {seq,previous}=plan(log,steps,action,lab);
  assert(Number.isSafeInteger(a.id)&&Number.isSafeInteger(b.id)&&previous<a.id&&a.id<b.id);
  assert(steps.every(t=>allowedFor(t.trim().split(' ')[1],lab)));
  const drive=parseDrive(log);
  if(action==='player'){
    assert(!drive.renderReady&&a.digest===playerHash&&b.digest===playerHash,'expected two exact PLAYER frames');
  }else{
    assert(a.digest!==playerHash&&b.digest!==playerHash&&drive.renderReady,'in-world camera or movement only');
    assert(/Jjamppong water interval v1 .*rt_valid=true .*tops=[1-9]/.test(log),'no active ray tracing');
    if(lab)assert(admitted(log,action,now),'missing recent in-game permission');
    // The renderer also checks the actual seat, controller, menu and camera on every poll.
  }
  return seq;
}
function history(s){
  const names=fs.readdirSync(s.bench).filter(n=>/^step-/i.test(n)).sort();
  assert(names.every((n,i)=>n===commandName(i+1)));
  return names.map(n=>read(join(s.bench,n)).toString());
}
// Only the last complete advertisement of the requested type can authorize
// a step. A truncated or malformed update must never revive an older grant.
function latest(log,kind,now){
  if(fault.test(log))return null;
  const lines=log.split(/\r?\n/);
  const tail=lines.pop();
  if(tail.includes('gameinput::bench:')||tail.includes('Jjamppong'))return null;
  const i=lines.findLastIndex(line=>line.includes('Jjamppong isolated '+kind));
  const j=lines.findLastIndex(line=>line.includes('Jjamppong QA released'));
  if(i<0||i<=j)return null;
  const entry=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z) +INFO +larp_hle::modules::gameinput::bench: Jjamppong isolated (camera|wake) v1 frame=([1-9]\d*) (.+)$/.exec(lines[i]);
  if(!entry||entry[2]!==kind||!Number.isSafeInteger(+entry[3]))return null;
  const at=Date.parse(entry[1]),age=now-at;
  if(!(age>=0&&age<=4600)||new Date(at).toISOString().slice(0,19)!==entry[1].slice(0,19))return null;
  // A later menu/seat/stop refusal supersedes an older wake grant even if
  // we have only read the first half of the next camera/wake report pair.
  if(kind==='wake'){
    const camera=lines.findLastIndex(line=>line.includes('Jjamppong isolated camera'));
    if(camera>i&&!/ (?:can_pan=true why="ok"|can_pan=false why="cinematic")$/.test(lines[camera]))return null;
  }
  if(j>=0){
    const prev=/^(\S+Z) +INFO +larp_hle::modules::gameinput::bench: Jjamppong QA released seq=[1-9]\d? frame=([1-9]\d*) interrupted=false$/.exec(lines[j]);
    if(!prev||!(+entry[3]>+prev[2]&&at>=Date.parse(prev[1])))return null;
    if(kind==='wake'&&now-Date.parse(prev[1])<3000)return null;
  }else if(kind==='wake')return null;
  return entry[4];
}
export function cameraReady(log,now=Date.now()){
  return latest(log,'camera',now)==='can_pan=true why="ok"';
}
export function wakeReady(log,action,now=Date.now()){
  if(!wakeAction(action))return false;
  const grant=/^can_wake=(true|false) can_nudge=(true|false) director="(?:non_gameplay|gameplay)"$/.exec(latest(log,'wake',now)??'');
  return !!grant&&grant[1]!==grant[2]&&grant[action==='wake'?1:2]==='true';
}
const admitted=(log,action,now)=>wakeAction(action)?wakeReady(log,action,now):cameraReady(log,now);
// Caller already holds exclusive(id). This is a single finite renderer test,
// and cannot be selected as a normal pad operation or be replayed.
// A power-of-two readback may be queued before arm and finish in warmup.
// Admit only after a recent Present watermark is clear of that boundary.
export function completedCapture(frames,power){
  const file=join(frames,'frame-'+power+'.png');
  if(!exists(file))return false;
  const fd=fs.openSync(pathCheck(file,false),'r');
  try{
    const size=fs.fstatSync(fd).size;
    if(size<45)return false;
    const end=Buffer.alloc(12);
    return fs.readSync(fd,end,0,end.length,size-end.length)===12&&end.toString('hex')==='0000000049454e44ae426082';
  } finally{fs.closeSync(fd)}
}
export function minuteClear(log,frames){
  const last=[...log.matchAll(/Jjamppong presentation route frame=(\d+) /g)].at(-1);
  const n=Number(last?.[1]);
  if(!Number.isSafeInteger(n)||n<1024)return false;
  const power=2**Math.floor(Math.log2(n));
  return n-power>=32&&power*2-n>192&&(!frames||completedCapture(frames,power));
}
export async function captureMinute(id,proof){
  rejectFailedPool(id);
  const s=session(id);
  const req=JSON.parse(s.request);
  assert((s.fsr||s.native)&&isMinute(req.sha256)&&req.minuteProtocol===1&&proof.engine===req.sha256&&proof.run===s.path);
  const expected=['player','wake','pan-right','pan-left','tilt-up','tilt-down'];
  assert.deepEqual(proof.proof.map(p=>p.op),expected);
  return guardFile(join(s.report,'measure-'+s.name+'.lock'),async()=>{
    const check=()=>{
      const log=livePadLog(s);
      assert(!exists(join(s.path,'exit.json'))&&!exists(s.stop)&&!fault.test(log));
      const steps=history(s);
      assert.deepEqual(steps,proof.proof.map(p=>p.frames[1]+' '+p.op+'\n'));
      assert.equal(plan(log,steps,'pan-right',true).seq,7);
      return log;
    };
    const until=Date.now()+24000;
    const clear=()=>{const text=check();return cameraReady(text)&&minuteClear(text,s.frames)};
    while(!clear()&&Date.now()<until)await sleep(250);
    assert(clear(),'no clean frame boundary for camera');
    const snap=await capturePadFrame(s);
    assert(!snap.player&&snap.id>proof.proof.at(-1).frames[2]);
    const power=2**Math.floor(Math.log2(snap.id));
    assert(snap.id-power>=32&&power*2-snap.id>40&&completedCapture(s.frames,power),'capture reservation too close or incomplete');
    const log=check();
    assert(cameraReady(log)&&(s.native?nativeProof(log):qualityProof(log)).length);
    const ms=Date.now()-Math.trunc(fs.statSync(snap.file).mtimeMs);
    assert(ms>=0&&ms<800);
    fresh(join(s.bench,commandName(7)),snap.id+' camera-minute\n');
    try{
      const start=Date.now();
      while(Date.now()-start<72000){
        await sleep(500);
        const text=livePadLog(s),rows=records(text).rows;
        assert(!fault.test(text)&&!exists(join(s.path,'exit.json'))&&!text.includes('camera minute veto'));
        assert(!rows.some(r=>r.includes('interrupted=true')||r.startsWith('refused ')));
        if(rows.length===13){assert(Date.now()-start<5000,'no minute admission');continue}
        assert(rows.length<=15&&rows[13].startsWith('started seq=7 id='+snap.id+' ')&&rows[13].endsWith(' action=CameraMinute'));
        if(rows.length===15){
          assert(/^released seq=7 frame=\d+ interrupted=false$/.test(rows[14]));
          return {id,frame:snap.id,digest:snap.digest,release:rows[14]};
        }
      }
      throw Error('minute release missing');
    }catch(e){
      if(!exists(s.stop)&&!exists(join(s.path,'exit.json')))fresh(s.stop,'');
      throw e;
    }
  });
}
export async function control(arm,action,expectedSeq){
  if(action!=='stop')rejectFailedPool(arm);
  assert(['probe','stop'].includes(action)||allowedFor(action,target(arm).lab));
  const s=session(arm);
  if(action==='stop'){if(!exists(s.stop))fresh(s.stop,'');return {stopped:true}}
  return guardFile(join(s.report,'measure-'+s.name+'.lock'),async()=>{
    if(action==='probe')return capturePadFrame(s);
    if(s.lab){
      const preflight=livePadLog(s);
      assert(preflight.includes('gameinput::bench: Jjamppong isolated pad v1'));
      if(action!=='player')assert(admitted(preflight,action),'no fresh, affirmative in-game state');
    }
    const first=plan(livePadLog(s),history(s),action,s.lab);
    if(expectedSeq!==undefined)assert.equal(first.seq,expectedSeq,'command sequence changed before capture');
    const a=await capturePadFrame(s);
    const [checkIdle]=await Promise.all([s.lab&&wakeAction(action)?prepareIdle(a):null,sleep(action==='player'?450:150)]);
    const b=await capturePadFrame(s);
    const match=checkIdle?await checkIdle(b):null;
    const log=livePadLog(s),seq=permit(action,log,history(s),a,b,s.lab);
    if(s.fsr&&action!=='player')assert(qualityProof(log).length,'missing FSR evidence');
    if(s.native&&action!=='player')assert(nativeProof(log).length,'missing native 4K evidence');
    assert.equal(seq,first.seq);
    assert(!exists(join(s.path,'exit.json'))&&!exists(s.stop));
    const ms=Date.now()-Math.trunc(fs.statSync(b.file).mtimeMs);
    assert(ms>=0&&ms<800);
    const file=join(s.bench,commandName(seq));
    fresh(file,b.id+' '+action+'\n');
    for(let i=0;i<40;i++){
      await sleep(100);
      const log=read(s.err).toString(),status=result(log,seq,action,b.id);
      if(status==='unknown')continue;
      assert.equal(status,'released',records(log).rows.at(-1));
      await sleep(wakeAction(action)?3100:action==='player'?1800:350);
      const c=await capturePadFrame(s);
      assert(c.id>b.id);
      return {seq,action,status,before:[a.id,b.id],after:c.id,changed:c.digest!==b.digest,playerAfter:c.player,
        ...(match?{match}:{})};
    }
    throw Error('no complete acknowledgment; no retry');
  });
}
if(import.meta.main){
 const [arm,action,...other]=process.argv.slice(2);
 assert(!other.length);
 const run=()=>control(arm,action);
 console.log(JSON.stringify(await (action!=='stop'&&target(arm).lab?exclusive(arm,run):run())));
}
