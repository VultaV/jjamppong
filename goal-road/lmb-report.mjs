// Read-only evidence from one process. Evidence of queued work cannot certify
// a final pixel, and a hypothetical trim counter does not free any resources.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {records} from './pad.mjs';
import {parseDrive} from './drive.mjs';
import {parseWater} from './water-log.mjs';

import {parseLmb} from './lmb-log-evidence.mjs';
export {parseLmb};
export function report(buffer){
 const n=buffer.lastIndexOf(10)+1;
 assert(n>0);
 const used=buffer.subarray(0,n),log=used.toString();
 const data=parseLmb(log),w=parseWater(log),state=parseDrive(log);
 const intervals=w.intervals.filter(x=>state.renderReady&&Date.parse(x.utc)-x.elapsed_us/1000>=Date.parse(state.renderReady.at));
 const sum=k=>intervals.reduce((n,x)=>n+x[k],0);
 const duration=sum('elapsed_us');
 return {schema:1,bytes:n,sha256:createHash('sha256').update(used).digest('hex'),
   isolated:log.includes('gameinput::bench: Jjamppong isolated pad v1'),qa:records(log).rows,
   renderReady:state.renderReady??null,window:duration?{seconds:duration/1e6,frames:sum('frames'),
      fps:sum('frames')*1e6/duration,over100ms:sum('over100'),maxMs:Math.max(...intervals.map(x=>x.max_us))/1000}:null,
   ...data,water:w,
   limits:['CPU DISCARD records can overlap water activity without affecting the same texture.',
    'Telemetry-only budget model. No trimming is performed by the model.',
    'All fully post-ready 10s intervals, including loading and captures. No native resolution or performance certification.']};
}
if(import.meta.main){
 const [dir,...extra]=process.argv.slice(2);assert(dir&&!extra.length);
 console.log(JSON.stringify(report(readFileSync(join(dir,'play.log.err'))),null,2));
}
