// Boot plus a single observed PLAYER action. No desktop automation.
// 'watch' attaches to a named, already launched pad trial. 'run' uses a fresh one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {rejectFailedPool} from './lmb-pool-arm.mjs';
import {assertObserverRoute} from './pilot-quality.mjs';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {control,target} from './water-pilot.mjs';
import {prepare as stageInputs} from './lmb-input.mjs';
import {base,pathCheck,read} from './vram-package.mjs';
import {trial,assertReleaseAllowed} from './water-run.mjs';
import {records} from './pad.mjs';
import {parseDrive} from './drive.mjs';
import {hash,playerHash} from './launch.mjs';
import {isQuality,isNativeMode,minuteEngine,focusEngine,focusModes,byMode,byEngine,drawnArm} from './pilot-quality.mjs';

const exists=f=>!!fs.lstatSync(f,{throwIfNoEntry:false});
const say=x=>console.log(JSON.stringify({...x,at:new Date().toISOString()}));
export function phase(log,seen){
 const qa=records(log);
 if(/panicked at|GPU page fault|device removed:|host GPU (failure|device removed)|exceeded LARP_CARD_WAIT_BOUND_S|DXGI_ERROR_DEVICE_(REMOVED|HUNG|RESET)/i.test(log))return 'fault';
 if(qa.rows.length>1||qa.tail.includes('Jjamppong QA '))return 'existing-command';
 if(parseDrive(log).renderReady)return 'already-loading';
 if(qa.rows[0]!=='pad ready')return 'waiting-pad';
 return seen?'verify-player':'waiting-player';
}
export function launchMode(lab,fsr,titleFlags,profiled,drawn,minute){
 assert(typeof minute==='boolean'||byMode(minute)||focusModes.includes(minute));
 assert(!minute||(lab&&fsr===!isNativeMode(minute)&&!titleFlags&&!profiled&&!drawn));
 assert([false,true,'plan'].includes(profiled)&&(!profiled||(fsr&&!titleFlags)));
 assert(!fsr||lab);
 assert(!titleFlags||fsr);
 return byMode(minute)?minute+'-play':typeof minute==='string'?'focus-'+minute+'-play':minute?'minute-play':drawn?'qs-drawn-play':profiled==='plan'?'qs-plan-play':
  profiled?'qs-trace-play':titleFlags?'qs-title-play':fsr?'qs-play':lab?'lmb-play':'play';
}
export async function auto(id,run=false,prepared=false,fsr=false,titleFlags=false,profiled=false,drawn=false,minute=false){
 if(run)rejectFailedPool(id);
 if(run)assertObserverRoute(id,minute);
 if(run&&(byMode(minute)||focusModes.includes(minute)))
   assertReleaseAllowed('play',byMode(minute)?.engine??focusEngine,minute,id);
 const {arm,runtime,lab}=target(id);
 const launch=launchMode(lab,fsr,titleFlags,profiled,drawn,minute);
 if(run)drawnArm(arm,lab,fsr,titleFlags,profiled,drawn);
 const work=join(runtime,'tests',arm),start=join(work,'started.json');
 let childError=null;
 assert(!prepared||(run&&lab));
 if(run){
   if(prepared){
     pathCheck(work);
     assert(!exists(start),'already started');
     // lmb-play rechecks all save and cache contents before launching.
     const receipt=target(id).report;
     for(const key of ['warm-','seed-'])pathCheck(join(receipt,key+arm+'.json'),false);
   }else{
     assert(!exists(work),'use an unused trial name');
     if(lab)stageInputs(arm,true,drawn);else trial('prepare',arm);
   }
   const child=spawn(process.execPath,[join(import.meta.dirname,'water-run.mjs'),launch,arm],
     {cwd:base,shell:false,windowsHide:true,stdio:['ignore','inherit','inherit']});
   child.once('error',err=>{childError=err});
   // The host can clean up a terminal's entire process tree when its root
   // exits. Keep the child referenced even after the check is complete.
   child.once('exit',(code,signal)=>{
     childError=new Error('trial exited '+(code??signal));
     if(signal||code!==0)process.exitCode=1;
   });
 }
 const check=()=>{if(childError)throw childError};
 const until=Date.now()+180000;
 while(!exists(start)&&Date.now()<until){check();await sleep(400)}
 check();
 const rec=JSON.parse(read(start)),path=resolve(runtime,rec.run);
 if(run){
   assert.equal(isQuality(rec.sha256),fsr);
   assert.equal(rec.sha256===minuteEngine,minute===true);
   assert.equal(rec.sha256===focusEngine,focusModes.includes(minute));
   assert.equal(byEngine(rec.sha256),byMode(minute));
 }
 assert(rec.mode===(lab?'lmb-':'water-')+arm&&path===join(runtime,'logs',path.split(/[\\/]/).at(-1))&&path.endsWith((isQuality(rec.sha256)?'-4k60-':'-4k30-')+rec.mode));
 const frames=pathCheck(join(path,'frames')),err=join(path,'play.log.err');
 const stop=()=>exists(join(frames,'bench','stop'))||exists(join(path,'exit.json'));
 let last='',seen=false;
 while(Date.now()<until){
   check();assert(!stop(),'trial stopped');
   // Observe the engine's automatic PNGs before requesting two fresh checks.
   if(!seen)seen=fs.readdirSync(frames).filter(f=>/^frame-[1-9]\d*\.png$/.test(f)).some(f=>{
     const file=pathCheck(join(frames,f),false);
     return fs.statSync(file).size===131265&&hash(read(file))===playerHash;
   });
   const state=phase(read(err).toString(),seen);
   if(state!==last){say({state});last=state}
   if(state==='verify-player'){
     await sleep(2700);
     check();assert(!stop(),'trial stopped');
     const result=await control(id,'player',1);
     say(result);
     assert(result.changed&&!result.playerAfter,'button released but PLAYER is still visible');
     return result;
   }
   assert(state.startsWith('waiting-'),'no new input in state '+state);
   await sleep(750);
 }
 throw Error('no exact PLAYER evidence within three minutes; no input');
}
if(import.meta.main){
 const [op,arm,...extra]=process.argv.slice(2);
 assert(['watch','run'].includes(op)&&!extra.length);
 try{await auto(arm,op==='run')}catch(err){console.error(err);process.exitCode=1}
}
