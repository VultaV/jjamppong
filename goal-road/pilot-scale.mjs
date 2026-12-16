// Offline comparison on the original four small tilt samples in trial 5.
// Preserve the failed 1/8-scale decision and inspect spatial quantization.
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {read,base,pathCheck} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {compareFrames} from './camera-shift.mjs';
import {verified} from './pilot-check.mjs';
import {result} from './pad.mjs';
export async function calibration(){
 const {run,frames,folder}=location('lmb-pad-5'),dir=join(base,'reports/vram/lmb-idle');
 const lines=read(join(folder,'check-pad-5.jsonl')).toString().trim().split('\n').map(s=>JSON.parse(s));
 assert(lines.at(-1).op==='tilt-up'&&lines.at(-1).good===false);
 const log=read(join(run,'play.log.err')).toString();
 const actions=[lines.at(-2),...['tilt-down-step','repeat-tilt-up','repeat-tilt-down'].map(n=>JSON.parse(read(join(dir,n+'.json'))))];
 const readings=[];
 for(const [i,row] of actions.entries()){
   const {seq,action,before,after}=row;
   assert(seq===5+i&&action===(i%2?'tilt-down':'tilt-up'));
   assert.equal(read(join(frames,'bench','step-00'+seq+'.txt')).toString(),before[1]+' '+action+'\n');
   const released=log.indexOf('Jjamppong QA released seq='+seq+' ');
   assert(released>0&&result(log.slice(0,log.indexOf('\n',released)+1),seq,action,before[1])==='released');
   const files=[...before,after].map(n=>pathCheck(join(frames,'frame-'+n+'.png'),false));
   for(const factor of [1,2,4]){
     const d=await compareFrames(files,'y',factor);
     readings.push({seq,action,divisor:8/factor,valid:verified(action,d),...d});
   }
 }
 return readings;
}
if(import.meta.main)console.log(JSON.stringify(await calibration(),null,2));
