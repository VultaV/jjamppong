// Local display comparison for a closed camera minute. No public log export,
// upload, community model, frame-kind inference or score.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {byEngine,isNativeMinute} from './pilot-quality.mjs';
import {pacing,minuteEnd} from './pilot-lows.mjs';

const sum=xs=>xs.reduce((a,b)=>a+b,0);
const one=n=>Math.round(n*10)/10;
const trials=['17','18','19','20'];

export function ratePair(us,cap){
  const local=pacing(us,cap),n=us.length;
  // The archived parser accepts up to 200k positive intervals under 5 s.
  // Never drop outliers or shorten the local window to fit those limits.
  assert(n>=300&&n<=200000&&us.every(v=>v<5000000),'not a comparable frame set');
  // Keep the exact order of operations from the archived JS display.
  // Rounding us/10 instead can change a binary floating-point tie.
  const ms=us.map(v=>Math.round((v/1000)*100)/100);
  const total=sum(ms),mean=total/n;
  const count=Math.max(1,Math.floor(n/100));
  const tail=ms.toSorted((a,b)=>b-a).slice(0,count);
  const sd=Math.sqrt(sum(ms.map(v=>(v-mean)**2))/n);
  const worst=us.reduce((a,b)=>Math.max(a,b),0);
  assert(total>0,'zero duration after rounding');
  return {
    frames:n,
    local:{...local,fps:Math.round(n*1e6/local.totalUs*1000)/1000,slowestMs:worst/1000},
    labDisplay:{seconds:Math.round(total/100)/10,fps:one(1000*n/total),low1Count:count,
      low1Fps:one(1000*count/sum(tail)),cov:Math.round((sd/mean)*1000)/1000}
  };
}

export function verifiedRates(n,{req,exit,receipt,metrics,frames,log,memory}){
  assert(trials.includes(n));
  const id='lmb-pad-'+n,profile=byEngine(req.sha256);
  assert(profile&&req.balance===id&&req.verified?.source===profile.source);
  assert(exit.code===0&&exit.signal===null,'requires a normally closed trial');
  const review=JSON.parse(receipt);
  assert.equal(metrics.id,id);
  assert.equal(review.id,id);
  assert.equal(review.save,req.fullDigest);
  assert.equal(review.exe,profile.engine);
  assert.equal(review.source,profile.source);
  for(const [key,data] of Object.entries({review:receipt,frames,log,memory}))
    assert.equal(sha(data),metrics[key+'SHA256'],key+' SHA-256 mismatch');
  assert.equal(review.logHash,metrics.logSHA256);
  const native=isNativeMinute(req.sha256);
  assert(req.mode===(native?'off':'quality')&&req.rt==='hardware'&&req.fg===false);
  assert(req.cap===(native?30:60)&&!!review.native===native);
  assert.deepEqual(req.output,[3840,2160]);
  const w=review.window;
  for(const k of ['first','last','frames','fps','startUtc','endUtc'])assert.equal(metrics.window[k],w[k],k);
  const rows=frames.toString().split(/\r?\n/);
  assert.equal(rows.pop(),'','incomplete frame trace');
  const all=rows.map(s=>{assert(/^[1-9]\d*$/.test(s)&&+s<=0xffffffff);return +s});
  // First recorded interval ends at present #2. Include the last complete
  // interval that reaches the requested 60 seconds, just as in the review.
  assert.equal(review.events.find(e=>e.name==='begin').frame+1,w.first);
  assert.equal(minuteEnd(all,w.first),w.last);
  const us=all.slice(w.first-2,w.last-1);
  assert.equal(sha(us.join('\n')+'\n'),w.traceHash,'interval SHA-256 mismatch');
  const rates=ratePair(us,req.cap);
  assert.equal(rates.frames,w.frames);
  for(const [k,v] of Object.entries(rates.local))assert.equal(v,w[k==='slowestMs'?'maxMs':k],k);
  const slow=us.map((v,i)=>({frame:w.first+i,us:v})).sort((a,b)=>b.us-a.us).slice(0,w.low1Count);
  assert.deepEqual(slow,review.slowest.map(({frame,us})=>({frame,us})));
  for(const [k,v] of Object.entries({count:w.low1Count,totalUs:w.low1Us,low1Fps:w.low1Fps,worstMs:w.maxMs}))
    assert.equal(metrics.tail[k],v,k);
  return {id,build:profile.mode,render:req.requiredExtent,upscaler:native?'off':'FSR Quality',
    traceHash:w.traceHash,first:w.first,last:w.last,...rates};
}

export function readRates(n){
  assert(trials.includes(n),'expected a trial ID from 17 to 20');
  const {req,run}=location('lmb-pad-'+n);
  const exit=JSON.parse(read(join(run,'exit.json')));
  assert(exit.code===0&&exit.signal===null,'requires a normally closed trial');
  const folder=join(base,'reports/vram/lmb-'+byEngine(req.sha256).mode);
  return verifiedRates(n,{req,exit,receipt:read(join(folder,'review-'+n+'.json')),
    metrics:JSON.parse(read(join(folder,'metrics-'+n+'.json'))),memory:read(join(folder,'memory-'+n+'.ndjson')),
    frames:read(join(run,'frametimes.us')),log:read(join(run,'play.log.err'))});
}

if(import.meta.main){
  const ids=process.argv.slice(2);
  assert(ids.length&&ids.every(id=>trials.includes(id))&&new Set(ids).size===ids.length,
    'usage: node lmb-lab-rates.mjs 17 18 [19] [20]');
  const result={scope:'Offline arithmetic only. No Lab score, official log or external submission. Native 4K is outside the Lab upscaling preset.',
    formula:'reports/portwatch/scoring-20261215/lab-hardware.js.txt lines 173-210',
    local:'Integer microseconds and ceil(n/100) slowest frames, with local target checks.',
    labDisplay:'Round each interval to 0.01 ms, take floor(n/100) slowest, display FPS to 0.1. No frame-kind metadata.',
    trials:ids.map(readRates)};
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
}
