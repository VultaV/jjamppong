// One bounded start-to-camera trial. Never generate OS events or repeat a
// command after an uncertain result. STOP is shared with the game.
import assert from 'node:assert/strict';
import {join,resolve,basename} from 'node:path';
import fs from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {auto} from './water-auto.mjs';
import {rejectFailedPool} from './lmb-pool-arm.mjs';
import {cameraReady,wakeReady,control,target,captureMinute,nativeProof} from './water-pilot.mjs';
import {compareFrames} from './camera-shift.mjs';
import {parseDrive} from './drive.mjs';
import {read,pathCheck,fresh} from './vram-package.mjs';
import {records} from './pad.mjs';
import {checkpoint,replay} from './pilot-review.mjs';
import {verified,exclusive} from './pilot-state.mjs';
export {verified};
import {Unsettled} from './idle-scene.mjs';
import {byEngine,isQuality,isMinute,isNativeMinute,qualityProof,assertObserverRoute} from './pilot-quality.mjs';
const say=o=>console.log(JSON.stringify({utc:new Date().toISOString(),...o}));
const fault=/panic(?:ked)? at|0x887a00(?:0[567]|20)|GPU page fault|device removed:|host GPU (failure|device removed)|exceeded LARP_CARD_WAIT_BOUND_S|DXGI_ERROR_DEVICE_(REMOVED|HUNG|RESET)|Jjamppong QA (?:stopped|refused)|interrupted=true/i;
// Closing immediately after the last controller receipt races two independent
// counters (10s telemetry and the water command batches). Publish the receipt
// only after both have actually passed the final input. Do not extend the
// measured window, issue more input, or infer coverage from wall time.
export function drained(log,release){
 const m=/^released seq=7 frame=([1-9]\d*) interrupted=false$/.exec(release);
 assert(m&&Number.isSafeInteger(+m[1]),'invalid last camera receipt');
 const end=+m[1];
 const lines=log.slice(0,log.lastIndexOf('\n')+1).split(/\r?\n/);
 let interval=0,batch=0,seen=false;
 for(const line of lines){
   assert(!fault.test(line),'fault while waiting for telemetry');
   if(line.endsWith('Jjamppong QA '+release))seen=true;
   const i=/larp_gpu::water_interval: Jjamppong water interval v1 through=(\d+) .* timed=true /.exec(line);
   const w=/larp_gpu::water_report: Jjamppong water batch v1 at=(\d+) keys=\d+ dropped=0$/.exec(line);
   if(i)interval=+i[1];
   if(w)batch=+w[1];
 }
 return seen&&interval>=end&&batch>end;
}
export async function drain(run,receipt){
 const until=Date.now()+25000;
 while(Date.now()<until){
   assert(!fs.existsSync(join(run,'exit.json'))&&!fs.existsSync(join(run,'frames','bench','stop')),'trial closed before telemetry');
   if(drained(read(join(run,'play.log.err')).toString(),receipt.release))return;
   await sleep(450);
 }
 throw Error('Final interval or water report missing. Do not repeat the camera command.');
}
export function evaluate(log,steps,now=Date.now()){
 assert(!fault.test(log),'trial stopped or fault');
 assert.deepEqual(steps.slice(0,1),['player']);
 const {rows}=records(log);
 assert.equal(rows.length,1+steps.length*2,'unexpected concurrent command');
 const world=parseDrive(log).renderReady;
 if(!world||!Number.isFinite(Date.parse(world.at))||now-Date.parse(world.at)<12000)return null;
 if(!/Jjamppong water interval v1 .*rt_valid=true .*tops=[1-9]/.test(log))return null;
 if(cameraReady(log,now)){
   const last=steps.at(-1);
   if(last==='tilt-down')return null;
   return ({'pan-right':'pan-left','pan-left':'tilt-up','tilt-up':'tilt-down'})[last]??'pan-right';
 }
 // No movement until the world has settled. One fallback step is permissible
 // only on foot when the right stick failed to leave the scripted view.
 if(now-Date.parse(world.at)<22000)return null;
 if(steps.length===1&&wakeReady(log,'wake',now))return 'wake';
 if(steps.length===2&&steps[1]==='wake'&&wakeReady(log,'nudge',now))return 'nudge';
 return null;
}
export function recheck(err,op,count){
 return err instanceof Unsettled&&(op==='wake'||op==='nudge')&&count<4;
}
export async function cycle(mode,id,pitch=false,pause=false){
 rejectFailedPool(id);
 assert(typeof pitch==='boolean'&&typeof pause==='boolean'&&(!pause||(pitch&&mode!=='resume')));
 return exclusive(id,()=>runCycle(mode,id,pitch,pause));
}
export function minuteMode(mode,pitch,pause){
 const native=/^(native-minute|native-profile|native48)(?:-prepared)?$/.exec(mode)?.[1];
 const focus=/^quality-focus-(base|mix4|mix16|rotate16)(?:-prepared)?$/.exec(mode);
 assert(native||focus||['run','prepared','watch','resume'].includes(mode)||/^quality(?:-(?:title|drawn|trace|plan|minute|anchor|copy|retain|profile|c56obs|qobserve|flight|triple|refit45|refit46|exact))?(?:-prepared)?$/.test(mode));
 const minute=native?(native==='native-minute'?'native':native):/^quality-(anchor|copy|retain|profile|c56obs|qobserve|flight|triple|refit45|refit46|exact)(?:-prepared)?$/.exec(mode)?.[1]??focus?.[1]??mode.startsWith('quality-minute');
 if(minute)assert(pitch&&!pause,'the minute run requires --pitch');
 return minute;
}
// The exact translator changes the on-disk shader key. Allow one longer
// wait for its first compilation after PLAYER, never for an input or fence.
export function cameraDeadline(engine,start){
 let compiling=byEngine(engine)?.mode==='exact';
 let end=start+(compiling?20*60*1000:150000);
 return (log,now)=>{
   if(compiling&&now<end&&log.includes('render phases are built')&&parseDrive(log).renderReady){
     compiling=false;
     end=now+150000;
   }
   return end;
 };
}
async function runCycle(mode,id,pitch,pause){
 const minute=minuteMode(mode,pitch,pause);
 if(mode!=='resume'&&mode!=='watch')assertObserverRoute(id,minute);
 const {arm,lab,runtime,report}=target(id);
 assert(lab);
 const profile=mode.startsWith('quality-plan')?'plan':mode.startsWith('quality-trace');
 const first=mode==='resume'?null:await auto(id,mode!=='watch',mode.endsWith('prepared'),mode.startsWith('quality'),mode.startsWith('quality-title'),profile,mode.startsWith('quality-drawn'),minute);
 const meta=JSON.parse(read(join(runtime,'tests',arm,'started.json')));
 assertObserverRoute(id,byEngine(meta.sha256)?.mode);
 const run=resolve(runtime,meta.run);
 const quality=isQuality(meta.sha256);
 const proofForStep=quality?qualityProof:isNativeMinute(meta.sha256)?nativeProof:null;
 if(isMinute(meta.sha256))assert(pitch&&!pause);
 assert(run===join(runtime,'logs',basename(run))&&run.endsWith((quality?'-4k60-':'-4k30-')+id));
 const frames=pathCheck(join(run,'frames')),trace=join(report,'check-'+arm+'.jsonl');
 if(first)fresh(trace,JSON.stringify(first)+'\n');
 const {steps,unstable:alreadyObserved}=first?{steps:['player'],unstable:0}:await checkpoint(id,pitch);
 const track=o=>{fs.appendFileSync(trace,JSON.stringify(o)+'\n');say(o)};
 const start=Date.now(),deadline=cameraDeadline(meta.sha256,start);
 let until=deadline('',start);
 let pending='',since=0,unstable=alreadyObserved;
 while(Date.now()<until){
   assert(!fs.existsSync(join(run,'exit.json'))&&!fs.existsSync(join(frames,'bench','stop')),'trial closed');
   const log=read(join(run,'play.log.err')).toString();
   until=deadline(log,Date.now());
   if(Date.now()>=until)break;
   const op=evaluate(log,steps);
   if(isMinute(meta.sha256)&&op){
     assert.equal(op,['player','wake','pan-right','pan-left','tilt-up','tilt-down'][steps.length],'unexpected minute step');
   }
   if(proofForStep&&op&&!proofForStep(log).length){pending='';await sleep(450);continue}
   if(!op||op!==pending){pending=op;since=Date.now()}
   // Give transitional states a chance to settle before a step. A fresh
   // permission is checked twice again inside control.
   if(!op||Date.now()-since<(op==='nudge'?4200:950)){await sleep(450);continue}
   assert(steps.length<=(pitch?6:4)&&!steps.includes(op));
   let res;
   try{res=await control(id,op,steps.length+1)}catch(err){
     if(!recheck(err,op,unstable++))throw err;
     assert(!fs.existsSync(join(frames,'bench','step-'+String(steps.length+1).padStart(3,'0')+'.txt')));
     track({observed:err.frames,reason:err.message,sent:false});
     pending='';await sleep(600);continue;
   }
   track(res);steps.push(op);
   assert.equal(res.status,'released');assert(!res.playerAfter);
   if(op.startsWith('pan-')||op.startsWith('tilt-')){
     const axis=op.startsWith('tilt-')?'y':'x';
     const motion=await compareFrames([...res.before,res.after].map(n=>pathCheck(join(frames,'frame-'+n+'.png'),false)),axis);
     const good=verified(op,motion);
     fresh(join(report,'check-'+arm+'-'+op+'.json'),JSON.stringify(motion,null,2)+'\n');
     const {direction,medianX4kPx,medianY4kPx,agree,matches}=motion.action;
     track({op,good,idle:motion.idle.direction,direction,medianX4kPx,medianY4kPx,agree,matches});
     assert(good,'cannot verify camera movement from background registration');
     if(pause&&op==='pan-right'){say({checkpoint:op,id});return}
     if(op===(pitch?'tilt-down':'pan-left')){
       track({complete:true,steps});
       if(isMinute(meta.sha256)){
         const receipt=await captureMinute(id,await replay(id));
         await drain(run,receipt);
         fresh(join(report,'minute-'+arm+'.json'),JSON.stringify(receipt,null,2)+'\n');
         say(receipt);
       }
       return;
     }
   }
   pending='';
   await sleep(2250);
 }
 throw Error('No stable camera permission. No further trial commands sent.');
}
if(import.meta.main){
 const [mode,id,flag,...extra]=process.argv.slice(2);
 assert(!extra.length&&[undefined,'--pitch','--checkpoint-pan'].includes(flag));
 // A failed check must stop automation without terminating the launched game.
 try{await cycle(mode,id,flag!==undefined,flag==='--checkpoint-pan')}catch(err){console.error(err);process.exitCode=1}
}
