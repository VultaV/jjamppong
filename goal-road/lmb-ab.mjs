// Review two closed runs from the exact same release, input and cache.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {reviewMinute} from './pilot-minute-review.mjs';
import {location} from './pilot-review.mjs';
import {sensors} from './pilot-pair.mjs';
import {focusEngine} from './pilot-quality.mjs';
import {base,read} from './vram-package.mjs';
import {hash} from './launch.mjs';
import {compareFrames} from './camera-shift.mjs';
const report=join(base,'reports/vram/lmb-focus');
const json=f=>JSON.parse(read(f));

async function entry(n){
 const id='lmb-pad-'+n;
 const {req,folder,arm,frames}=location(id);
 const result=await reviewMinute(id);
 const {balance,hostMap,...settings}=req;
 assert.equal(balance,id);
 assert.equal(req.sha256,focusEngine);
 const {mode,...warm}=json(join(folder,'warm-'+arm+'.json'));
 assert.equal(mode,id);
 const buf=read(join(report,'memory-'+n+'.ndjson'));
 const rows=buf.toString().trim().split(/\r?\n/).map(s=>JSON.parse(s));
 assert(rows.length>0&&rows.every((r,i)=>r.birthUtc===rows[0].birthUtc&&r.schema===2&&r.package==='play-lmb-focus'&&(!i||r.sample===rows[i-1].sample+1)));
 const metrics=sensors(rows,result.window);
 assert(metrics.samples>=55);
 const snap=json(join(folder,'minute-'+arm+'.json'));
 const picture=join(frames,'frame-'+snap.frame+'.png');
 assert.equal(hash(read(picture)),snap.digest);
 return {settings,warm,picture,result:{...result,metrics,memorySha256:hash(buf),snap}};
}

export async function pair(a,b){
 const control=await entry(a),experiment=await entry(b);
 assert.deepEqual(experiment.settings,control.settings);
 assert.deepEqual(experiment.warm,control.warm);
 assert.equal(control.result.hostMap,'base');
 assert.notEqual(experiment.result.hostMap,'base');
 const diff={};
 for(const k of ['fps','low1Fps','p50ms','p95ms','p99ms','maxMs','over50','over100']){
   const val=experiment.result.window[k]-control.result.window[k];
   assert(Number.isFinite(val));
   diff[k]=Number(val.toFixed(5));
 }
 const alignment={};
 for(const axis of ['x','y']){
   const {action}=await compareFrames([control.picture,control.picture,experiment.picture],axis);
   const {direction,medianX4kPx,medianY4kPx,agree,matches}=action;
   alignment[axis]={direction,medianX4kPx,medianY4kPx,agree,matches};
 }
 return {settings:control.settings,warm:control.warm,control:control.result,experiment:experiment.result,diff,alignment,
   limits:'Single ordered pair. Same saved location and timed camera commands. Background scene and driver cache not deterministic. No driving, console or scoring claim.'};
}
if(import.meta.main){
 const [a,b,...extra]=process.argv.slice(2);
 assert(!extra.length&&[a,b].every(n=>/^[1-9]\d?$/.test(n)));
 console.log(JSON.stringify(await pair(a,b),null,2));
}
