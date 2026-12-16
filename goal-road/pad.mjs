// One CLI request -> at most one immutable QA step. No OS input or launch.
import fs from 'node:fs';
import {basename,join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {telemetry} from '../goal-amd11/telemetry.mjs';
import {ready} from '../goal-amd11/lab.mjs';
import {guardFile} from '../goal-pace/guard.mjs';
import {modeOf} from './trials.mjs';
import {parseDrive} from './drive.mjs';

const root=resolve(import.meta.dirname,'..');
const ensure=(ok,why)=>{if(!ok)throw Error(why)};
const positive=x=>Number.isSafeInteger(x)&&x>0;
const rejected='refused_or_interrupted';
const pulses={
  player:['Player',4], 'pan-left':['PanLeft',10], 'pan-right':['PanRight',10],
  'tilt-up':['TiltUp',5], 'tilt-down':['TiltDown',5], walk:['Walk',13],back:['Back',13],
  'strafe-left':['StrafeLeft',13],'strafe-right':['StrafeRight',13],
  'drive-12':['Drive12',12],'drive-20':['Drive20',20],'drive-32':['Drive32',32],
  'reverse-12':['Reverse12',12],'reverse-20':['Reverse20',20],'reverse-32':['Reverse32',32],
  'steer-left':['SteerLeft',12],'steer-right':['SteerRight',12]
};
export const actions=Object.freeze(Object.keys(pulses));
const driver=a=>/^(drive|reverse|steer)-/.test(a);

export function roadName(run){
  const name=basename(run);
  const m=/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z-4k(?:30|60)-road$/.exec(name);
  ensure(m&&modeOf(name)&&run===join(root,'play-road','logs',name),'expected play-road log directory');
  const stamp=m[1]+'T'+m[2]+':'+m[3]+':'+m[4]+'.'+m[5]+'Z';
  ensure(Number.isFinite(Date.parse(stamp))&&new Date(stamp).toISOString()===stamp,'bad road timestamp');
  return name;
}
export function lockName(run){return 'measure-'+roadName(run)+'.lock'}

const fault=/0x887a00(?:0[567]|20)|device removed:|host GPU (failure|device removed)|GPU page fault|page fault at GPU address|DXGI_ERROR_DEVICE_(REMOVED|HUNG|RESET)|panicked at|Jjamppong QA stopped/i;
const bench=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z) +INFO +larp_hle::modules::gameinput::bench: Jjamppong QA (.+)$/;
export function records(raw){
  const lines=raw.split(/\r?\n/);
  const tail=lines.pop(); // Never consume a partially written acknowledgement.
  const rows=[];
  for(const line of lines){
    if(!line.includes('Jjamppong QA '))continue;
    const m=bench.exec(line);
    ensure(m&&Number.isFinite(Date.parse(m[1]))&&new Date(m[1]).toISOString().slice(0,19)===m[1].slice(0,19),
      'malformed QA record');
    rows.push(m[2]);
  }
  return {rows,tail};
}
const entryPulses=Object.freeze({wake:['Wake',4],nudge:['Nudge',5]});
function acknowledgement(rows,seq,action,id,entry=false) {
  const isolated=entry&&Object.hasOwn(entryPulses,action);
  if(!positive(seq)||seq>96||(!isolated&&!actions.includes(action))||!positive(id))return rejected;
  if(!rows.length)return 'unknown';
  const start=/^started seq=([1-9]\d?) id=([1-9]\d*) frame=([1-9]\d*) action=([A-Za-z0-9]+)$/.exec(rows[0]);
  const [expected,budget]=(isolated?entryPulses:pulses)[action];
  if(!start||+start[1]!==seq||+start[2]!==id||start[4]!==expected||rows.length>2)return rejected;
  const at=+start[3];
  if(!positive(at)||at<id||at-id>30)return rejected;
  if(rows.length===1)return 'unknown';
  const end=/^released seq=([1-9]\d?) frame=([1-9]\d*) interrupted=false$/.exec(rows[1]);
  return end&&+end[1]===seq&&positive(+end[2])&&+end[2]-at>=budget?'released':rejected;
}
export function result(log,seq,action,id){
  if(fault.test(log))return rejected;
  const {rows,tail}=records(log);
  if(tail.includes('Jjamppong QA '))return 'unknown';
  const selected=rows.filter(row=>row.split(' ').includes('seq='+seq));
  return acknowledgement(selected,seq,action,id,true);
}

// Only a complete sequence of unambiguous releases can authorize another file.
// File names and log history are checked separately, including orphan acks.
export function nextStep(log,commands,action){
  ensure(actions.includes(action),'unlisted motion');
  ensure(commands.length<96,'QA limit');
  ensure(!fault.test(log),'QA halted or faulted');
  const {rows,tail}=records(log);
  ensure(!tail.includes('Jjamppong QA ')&&rows.shift()==='pad ready'&&rows.length===2*commands.length,
    'QA not ready or previous step uncertain');
  let previous=0;
  for(const [i,text] of commands.entries()){
    const p=/^([1-9]\d*) ([a-z0-9-]+)\r?\n?$/.exec(text);
    ensure(p&&+p[1]>previous&&(p[2]!=='player'||i===0)
      &&acknowledgement(rows.slice(i*2,i*2+2),i+1,p[2],+p[1])==='released','previous step incomplete');
    previous=+p[1];
  }
  ensure(action!=='player'||!commands.length,'initial screen step already used');
  return {seq:commands.length+1,previous};
}

export function driverEvidence(log){
  ensure(!fault.test(log),'failed session');
  const state=parseDrive(log);
  const last=state.samples.at(-1);
  // A layout can remain unchanged for minutes. The observation is a necessary
  // precondition only. Live, per-poll seat confirmation belongs to the rig.
  ensure(state.renderReady&&state.through?.state!=='gpu_fault'&&last?.state==='Driver'
    &&['layout','seat_change'].includes(last.source)&&last.line>state.renderReady.line,
    'driver evidence required after render ready');
  ensure(!state.ignoredPartialLine,'incomplete log during driver check');
  return last;
}
export function ready60(t,age){
  const r=t?.requested,o=t?.observed,f=o?.fsr;
  const since=Date.parse(o?.lastLogAt)-Date.parse(f?.lastAt);
  const size=(p,w,h)=>Array.isArray(p)&&p.length===2&&p[0]===w&&p[1]===h;
  return Number.isFinite(age)&&age>=0&&age<2000&&t?.gpuFault?.detected===false
    &&r?.profile==='4k60'&&r.cap===60&&r.oneQueue===true&&r.rt==='hardware'&&r.fg===false
    &&size(r.output,3840,2160)&&o?.oneQueue===true&&o.renderReady===true&&o.rt===true
    &&o.fgAtStart===false&&[false,null].includes(o.fg)&&[false,null].includes(o.fgGenerated)
    &&Number.isSafeInteger(o.shaderOpt)&&o.shaderOpt>=0&&o.requestedIntervalUs===16667
    &&f?.errors===0&&f.postReadySamples>0&&f.runtime==='4.1.2'&&Number.isFinite(f.sharpness)
    &&since>=0&&since<=16000&&size(f.output,3840,2160)&&size(f.render,2560,1440)
    &&['rendering_signals','gameplay_signals'].includes(t.world?.status)
    &&t.performance?.status==='ok'&&t.performance.afterRenderReady===true&&t.performance.seconds>=60;
}
export function verifyProbe(action,t,age,isPlayer,log,request){
  ensure(actions.includes(action)&&request?.qaPad===true&&request.qaDrive===true,'not an opted-in road action');
  ensure(t?.gpuFault?.detected===false&&Number.isFinite(age)&&age>=0&&age<2000,'stale or failed');
  if(action==='player'){
    ensure(t.observed?.fsr?.samples===0&&isPlayer===true,'not the verified PLAYER prompt');
  }else{
    const valid=request.profile==='4k60'?request.cap===60&&ready60(t,age):ready(t,age);
    ensure(valid&&isPlayer===false,'world evidence insufficient');
    if(driver(action))driverEvidence(log);
  }
}

function check(path,dir=false){
  const s=fs.lstatSync(path);
  ensure(!s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()&&s.nlink===1),'unexpected file or link');
  return path;
}
const load=path=>fs.readFileSync(check(path),'utf8');
const ageOf=path=>Date.now()-Math.trunc(fs.statSync(check(path)).mtimeMs);
const commandName=n=>'step-'+String(n).padStart(3,'0')+'.txt';
function session(run,api){
  const path=resolve(run),name=roadName(path);
  const frames=join(path,'frames'),bench=join(frames,'bench');
  for(const dir of [root,join(root,'play-road'),join(root,'play-road','logs'),path,frames,bench])check(dir,true);
  const request=JSON.parse(load(join(path,'request.json')));
  ensure(request.qaPad===true&&request.qaDrive===true&&api.trialMode(name,request)===modeOf(name),'invalid road profile');
  return {path,frames,bench,request,log:join(path,'play.log.err'),api};
}
function active(s){
  ensure(!fs.lstatSync(join(s.bench,'stop'),{throwIfNoEntry:false}),'QA halted');
  const age=ageOf(join(s.path,'frametimes.us'));
  ensure(age>=0&&age<2000,'trace is not live');
  const log=load(s.log);
  ensure(!fault.test(log)&&records(log).rows[0]==='pad ready','QA not ready or faulted');
  return {age,log};
}
function plan(s,log,action){
  const files=fs.readdirSync(s.bench).filter(n=>/^step-/i.test(n)).sort();
  ensure(files.every((n,i)=>n===commandName(i+1)),'invalid or missing step file');
  return nextStep(log,files.map(n=>load(join(s.bench,n))),action);
}
async function fresh(s){
  active(s);
  const before=new Set(fs.readdirSync(s.frames));
  const marker=join(s.frames,'now');
  fs.writeFileSync(marker,'',{flag:'wx'});
  for(let i=0;i<80;i++){
    await sleep(50);
    if(fs.lstatSync(marker,{throwIfNoEntry:false}))continue;
    const names=fs.readdirSync(s.frames).filter(n=>!before.has(n)&&/^frame-[1-9]\d*\.png$/.test(n));
    if(!names.length)continue;
    ensure(names.length===1,'ambiguous capture');
    const name=names[0],file=check(join(s.frames,name)),id=Number(name.slice(6,-4));
    ensure(positive(id)&&fs.statSync(file).size<=48*1024*1024,'invalid frame');
    const png=fs.readFileSync(file);
    if(png.length<32||png.toString('ascii',png.length-8,png.length-4)!=='IEND')continue;
    ensure(png.toString('hex',0,8)==='89504e470d0a1a0a'&&png.toString('ascii',12,16)==='IHDR'
      &&png.readUInt32BE(16)===3840&&png.readUInt32BE(20)===2160,'expected a 4K PNG');
    const digest=s.api.hash(png);
    return {name,file,id,digest,player:digest===s.api.playerHash};
  }
  throw Error('fresh frame unavailable');
}
// Optional in-pulse diagnostic. A PNG after release can hide transient motion.
// Only an engine-confirmed start is eligible. A late capture is never labelled
// as in-pulse, and no extra input is sent for a missed frame.
export function pulseFrame(log,seq,action,id,frame){
  if(!driver(action)||!positive(frame)||result(log,seq,action,id)!=='released')return null;
  const pair=records(log).rows.filter(row=>row.split(' ').includes('seq='+seq));
  const [start,end]=pair.map(row=>Number(/\bframe=(\d+)/.exec(row)[1]));
  return {start,end,frame,inside:frame>start&&frame<end};
}
async function step(s,action,mid=false){
  ensure(!mid||driver(action),'mid capture is for driver actions');
  const first=active(s);
  const {seq,previous}=plan(s,first.log,action);
  if(action==='player'){
    ensure(s.api.hash(fs.readFileSync(check(join(s.bench,'player.png'))))===s.api.playerHash,'bad PLAYER reference');
  }
  if(driver(action))driverEvidence(first.log);
  check(join(s.path,'play.log'));
  const t=telemetry(s.path,60);
  const probe=await fresh(s);
  const {age,log}=active(s);
  const latest=plan(s,log,action);
  ensure(latest.seq===seq&&latest.previous===previous&&probe.id>previous,'sequence changed or reused capture');
  verifyProbe(action,t,age,probe.player,log,s.request);
  const pngAge=ageOf(probe.file);
  ensure(pngAge>=0&&pngAge<=1200,'expired PNG');
  const file=join(s.bench,commandName(seq));
  fs.writeFileSync(file,probe.id+' '+action+'\n',{flag:'wx'});
  let during=null;
  for(let i=0;i<36;i++){
    await sleep(100);
    const current=load(s.log);
    const status=result(current,seq,action,probe.id);
    if(mid&&!during&&status==='unknown'&&records(current).rows.at(-1)?.startsWith('started seq='+seq+' ')){
      during=await fresh(s);
      console.log(JSON.stringify({seq,candidate:during.name}));
    }
    if(status==='unknown')continue;
    console.log(JSON.stringify({seq,action,before:probe.name,status}));
    ensure(status==='released','engine refused or interrupted, do not retry');
    if(mid)console.log(JSON.stringify({seq,sample:during?pulseFrame(current,seq,action,probe.id,during.id):null}));
    await sleep(2400);
    const after=await fresh(s);
    console.log(JSON.stringify({seq,after:after.name,pixelFileChanged:after.digest!==probe.digest}));
    return;
  }
  throw Error('uncertain acknowledgement, do not retry');
}

export async function command([run,action,...extra]){
  const mid=extra.length===1&&extra[0]==='--mid'&&driver(action);
  ensure(typeof run==='string'&&run.length&&(!extra.length||mid)&&
    (action==='stop'||action==='probe'||actions.includes(action)),'expected <road-log-folder> and one action');
  roadName(resolve(run));
  ensure(process.platform==='win32','Windows only');
  const api=await import('./launch.mjs');
  const s=session(run,api);
  if(action==='stop'){
    // Stopping the rig cannot create an input. Keep available during measurement.
    const p=join(s.bench,'stop');
    if(!fs.lstatSync(p,{throwIfNoEntry:false}))fs.writeFileSync(p,'',{flag:'wx'});
    return;
  }
  ensure(api.verifyTrial(s.path,s.request)===modeOf(basename(s.path)),'missing road receipt');
  const reports=check(join(root,'reports'),true);
  const folder=check(join(reports,'road'),true);
  return guardFile(join(folder,lockName(s.path)),async()=>{
    if(action==='probe'){
      const {name,player}=await fresh(s);
      console.log(JSON.stringify({name,player}));
      return {name,player};
    }
    return step(s,action,mid);
  });
}
if(import.meta.main){
  try{await command(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=1}
}
