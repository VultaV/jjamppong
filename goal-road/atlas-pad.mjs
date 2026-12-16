// One optional, bounded on-foot pulse for the isolated Atlas visibility run.
// No launcher entry point, desktop input, driver, PLAYER or command sequences.
import fs from 'node:fs';
import {join,resolve,basename} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {summarize} from '../goal-amd11/telemetry.mjs';
import {guardFile} from '../goal-pace/guard.mjs';
import {nextStep as roadNext,result as roadResult,ready60,records} from './pad.mjs';
import {parseDrive} from './drive.mjs';

const root=resolve(import.meta.dirname,'..');
const mode='atlas-visibility';
const exe='9A6E1E9287FD20ED5F09F5983510F23116596FAA1EE9584CE82332D9C0286BA4';
const allowed=a=>actions.includes(a);
const requireThat=(ok,msg)=>{if(!ok)throw Error(msg)};
export const actions=Object.freeze(['pan-left','pan-right','tilt-up','tilt-down',
  'walk','back','strafe-left','strafe-right']);

export function atlasName(run){
  const name=basename(run);
  const m=/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z-4k60-atlas-visibility$/.exec(name);
  requireThat(m&&m[0]===name&&run===join(root,'play-atlas','logs',name),'expected an Atlas visibility log directory');
  const iso=m[1]+'T'+m[2]+':'+m[3]+':'+m[4]+'.'+m[5]+'Z';
  requireThat(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString()===iso,'bad visibility timestamp');
  return name;
}
export function lockName(run){return 'measure-'+atlasName(run)+'.lock'}
export function argumentsFor(args){
  const [run,action]=args;
  requireThat(args.length===2&&typeof run==='string'&&run.length>0&&
    (allowed(action)||action==='probe'||action==='stop'),'expected <atlas-visibility-log-folder> and one action');
  const path=resolve(run);
  atlasName(path);
  return {path,action};
}
export function profile(req){
  requireThat(req?.balance===mode&&req.qaPad===true&&req.qaDrive===false&&req.sha256===exe&&
    req.profile==='4k60'&&req.mode==='quality'&&req.cap===60&&req.rt==='hardware'&&req.fg===false&&
    req.capture===true&&req.oneQueue===true&&Array.isArray(req.output)&&req.output.length===2&&
    req.output[0]===3840&&req.output[1]===2160,'Atlas visibility not opted in');
}
export function nextStep(log,steps,action){
  requireThat(allowed(action),'walk or camera only');
  // Road history also permits driver actions and the PLAYER prompt. Neither is
  // legitimate in this trial, even with a complete acknowledgement.
  for(const text of steps){
    const m=/^[1-9]\d* ([a-z-]+)\r?\n?$/.exec(text);
    requireThat(m&&m[0]===text&&allowed(m[1]),'foreign step in Atlas history');
  }
  return roadNext(log,steps,action);
}
export function result(log,seq,action,id){
  requireThat(allowed(action),'walk or camera only');
  return roadResult(log,seq,action,id);
}
export function verifyProbe(action,t,age,player,log,req){
  profile(req);
  requireThat(allowed(action)&&player===false&&t?.requested?.balance===mode&&
    t.requested.mode==='quality'&&ready60(t,age),'fresh 4K world evidence required');
  const state=parseDrive(log);
  const last=state.samples.at(-1);
  // A None layout is NOT proof of a seated state or of movement. The engine
  // must still obtain checked_seat() == Some(Seat::None) on every active poll.
  requireThat(state.renderReady&&!state.ignoredPartialLine&&state.through?.state!=='gpu_fault'&&
    last?.line>state.renderReady.line&&
    ((last.state==='NoneOrUnavailable'&&['layout','seat_change'].includes(last.source))||
     (last.state==='OnFoot'&&last.source==='checked_qa')),'missing foot layout or incompatible seat');
}

function check(p,dir=false){
  const st=fs.lstatSync(p);
  requireThat(!st.isSymbolicLink()&&(dir?st.isDirectory():st.isFile()&&st.nlink===1)
    &&fs.realpathSync.native(p)===p,'unexpected file or link');
  return p;
}
const read=p=>fs.readFileSync(check(p),'utf8');
const age=p=>Date.now()-Math.trunc(fs.statSync(check(p)).mtimeMs);
const exists=p=>Boolean(fs.lstatSync(p,{throwIfNoEntry:false}));
const stepName=n=>'step-'+String(n).padStart(3,'0')+'.txt';
function session(path){
  const frames=join(path,'frames'),bench=join(frames,'bench');
  const base=join(root,'play-atlas');
  for(const d of [root,base,join(base,'logs'),path,frames,bench])check(d,true);
  const request=read(join(path,'request.json'));
  const req=JSON.parse(request);
  profile(req);
  return {path,frames,bench,request,req,stop:join(bench,'stop'),err:join(path,'play.log.err'),
    times:join(path,'frametimes.us'),out:join(path,'play.log')};
}
function active(s){
  check(s.bench,true);
  requireThat(!exists(s.stop),'QA halted');
  const ms=age(s.times);
  requireThat(ms>=0&&ms<2000,'trace is not live');
  requireThat(read(join(s.path,'request.json'))===s.request,'request changed');
  const log=read(s.err),qa=records(log);
  requireThat(qa.rows[0]==='pad ready'&&!qa.rows.some(v=>v.startsWith('stopped'))&&
    !/panicked at|device removed:/i.test(log)&&summarize({err:log}).gpuFault.detected===false,
    'QA unavailable or faulted');
  return log;
}
function plan(s,log,action){
  const names=fs.readdirSync(s.bench).filter(n=>/^step-/i.test(n)).sort();
  requireThat(names.every((n,i)=>n===stepName(i+1)),'unexpected or missing step file');
  return nextStep(log,names.map(n=>read(join(s.bench,n))),action);
}
// Shared capture and liveness checks. Each runner validates its own trial first.
export {fresh as capturePadFrame,active as livePadLog};
async function fresh(s){
  active(s);
  const before=new Set(fs.readdirSync(check(s.frames,true)));
  const marker=join(s.frames,'now');
  fs.writeFileSync(marker,'',{flag:'wx'});
  for(let i=0;i<80;i++){
    await sleep(50);
    if(exists(marker))continue;
    const names=fs.readdirSync(s.frames).filter(n=>!before.has(n)&&/^frame-[1-9]\d*\.png$/.test(n));
    if(!names.length)continue;
    requireThat(names.length===1,'ambiguous capture');
    const name=names[0],file=check(join(s.frames,name)),id=Number(name.slice(6,-4));
    requireThat(Number.isSafeInteger(id)&&id>0&&fs.statSync(file).size<=48*1024*1024,'invalid frame');
    const png=fs.readFileSync(file);
    if(png.length<32||png.toString('hex',png.length-8)!=='49454e44ae426082')continue;
    requireThat(png.toString('hex',0,8)==='89504e470d0a1a0a'&&png.toString('ascii',12,16)==='IHDR'&&
      png.readUInt32BE(16)===3840&&png.readUInt32BE(20)===2160,'expected a 4K PNG');
    const digest=s.hash(png),ms=age(file);
    requireThat(ms>=0&&ms<=1200,'expired PNG');
    return {name,file,id,digest,player:digest===s.playerHash};
  }
  throw Error('fresh frame unavailable');
}
async function step(s,action){
  const first=plan(s,active(s),action);
  const before=await fresh(s);
  const log=active(s);
  const {seq,previous}=plan(s,log,action);
  requireThat(seq===first.seq&&previous===first.previous&&before.id>previous,'changed history or old frame');
  const t=summarize({request:s.request,err:log,out:read(s.out),times:read(s.times)},60);
  verifyProbe(action,t,age(s.times),before.player,log,s.req);
  const ms=age(before.file);
  requireThat(ms>=0&&ms<=1200&&!exists(s.stop),'expired PNG or QA stopped');
  fs.writeFileSync(join(check(s.bench,true),stepName(seq)),before.id+' '+action+'\n',{flag:'wx'});
  for(let i=0;i<36;i++){
    await sleep(100);
    const status=result(read(s.err),seq,action,before.id);
    if(status==='unknown')continue;
    console.log(JSON.stringify({seq,action,before:before.name,status}));
    requireThat(status==='released','engine refused or interrupted, do not retry');
    await sleep(2400);
    const after=await fresh(s);
    requireThat(after.id>before.id,'unconfirmed post-action capture');
    console.log(JSON.stringify({seq,after:after.name,pixelFileChanged:before.digest!==after.digest}));
    return;
  }
  throw Error('uncertain acknowledgement, do not retry');
}
export async function command(args){
  const {path,action}=argumentsFor(args);
  requireThat(process.platform==='win32','Windows only');
  const s=session(path);
  if(action==='stop'){
    // As in Road, a stop cannot synthesize an input and stays available
    // even if the measurement lock is held or the trace has gone stale.
    if(!exists(s.stop))fs.writeFileSync(s.stop,'',{flag:'wx'});
    return;
  }
  const {verifyVisibilityTrial}=await import('./launch-atlas.mjs');
  requireThat(verifyVisibilityTrial(s.path,s.req)===mode,'missing Atlas visibility receipt');
  const {hash,playerHash}=await import('./launch.mjs');
  Object.assign(s,{hash,playerHash});
  const reports=check(join(root,'reports'),true);
  const folder=check(join(reports,'atlas'),true);
  return guardFile(join(folder,lockName(s.path)),async()=>{
    if(action==='probe'){
      const {name,player}=await fresh(s);
      console.log(JSON.stringify({name,player}));
      return {name,player};
    }
    return step(s,action);
  });
}
if(import.meta.main){
  try{await command(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=1}
}
