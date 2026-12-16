// Checkpoint parsing has no input side effects. An uncertain command is
// terminal for the current trial, even when the images look plausible.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {once} from 'node:events';
const directions={'pan-right':'left','pan-left':'right','tilt-up':'down','tilt-down':'up'};
export function verified(op,d){
 return Object.hasOwn(directions,op)&&d.idle.direction==='still'&&d.action.direction===directions[op];
}
export function prefix(data,pitch){
 assert(Array.isArray(data)&&data.length&&typeof pitch==='boolean');
 const steps=[];
 let pending='',unstable=0,prev=0;
 for(const r of data){
   assert(r&&typeof r==='object'&&!Array.isArray(r)&&!('complete' in r));
   if(pending){
     assert(r.op===pending&&r.good===true&&r.idle==='still'&&r.direction===directions[pending]&&!('action' in r));
     pending='';
   }else if(r.sent===false){
     assert(!('action' in r)&&!('op' in r)&&steps.length>=1&&steps.length<=2&&++unstable<=4);
     assert(steps.at(-1)==='player'||steps.at(-1)==='wake');
     assert(Array.isArray(r.observed)&&r.observed.length===2&&r.observed.every(Number.isSafeInteger));
     assert(prev<r.observed[0]&&r.observed[0]<r.observed[1]);
     prev=r.observed[1];
   }else{
     assert(r.seq===steps.length+1&&r.status==='released'&&r.playerAfter===false&&typeof r.action==='string'&&!('op' in r));
     assert(Array.isArray(r.before)&&r.before.length===2&&[...r.before,r.after].every(Number.isSafeInteger));
     assert(prev<r.before[0]&&r.before[0]<r.before[1]&&r.before[1]<r.after);
     prev=r.after;
     steps.push(r.action);
     if(Object.hasOwn(directions,r.action))pending=r.action;
   }
 }
 const valid=[[],['wake'],['wake','nudge']].some(entry=>{
   const full=['player',...entry,'pan-right','pan-left',...(pitch?['tilt-up','tilt-down']:[])];
   return steps.length>0&&steps.length<full.length&&steps.every((op,i)=>op===full[i]);
 });
 assert(!pending&&valid,'finished, uncertain, or out-of-order checkpoint');
 return {steps,unstable};
}
// One controller per trial. A Windows named pipe has no persistent lockfile
// to remove after a controller crash. No client data is consumed.
export async function exclusive(id,callback){
 assert(process.platform==='win32'&&/^lmb-pad-[1-9]\d?$/.test(id));
 const tag=createHash('sha256').update(import.meta.dirname.toLowerCase()+'|'+id).digest('hex');
 const lock=createServer(socket=>socket.destroy());
 const opened=once(lock,'listening');
 lock.listen({path:'\\\\.\\pipe\\jjamppong-qa-'+tag,exclusive:true});
 await opened;
 try{return await callback()}finally{await new Promise(resolve=>lock.close(resolve))}
}
