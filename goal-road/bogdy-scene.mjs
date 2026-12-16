// Read-only scene diagnostics for completed Jjamppong camera minutes.
// Borrow the distinction between environment, location and camera path.
// A pad receipt is not a measurement of the resulting view.
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {reviewMinute} from './pilot-minute-review.mjs';
import {stats} from './pilot-pair.mjs';
import {minuteEnd} from './pilot-lows.mjs';
import {audit as alignment} from './lmb-alignment40.mjs';

export function phases({events,window:w},values){
  assert(w,'incomplete run');
  assert.deepEqual(events.map(e=>e.name),['armed','begin','right','right_end','left','left_end','done']);
  const [,begin,right,rEnd,left,lEnd,done]=events;
  assert(events.every((e,i)=>Number.isSafeInteger(e.frame)&&Number.isSafeInteger(e.ms)
    &&(!i||(e.frame>events[i-1].frame&&e.ms>events[i-1].ms))));
  assert.equal(w.first,begin.frame+1);
  assert.equal(w.last,minuteEnd(values,w.first));
  assert(lEnd.frame<w.last&&w.last<done.frame);
  // First delta in the file is Present 1 -> 2. Each section is (after, through].
  function section(after,through){
    const us=values.slice(after-1,through-1);
    assert.equal(us.length,through-after);
    assert(us.length>0);
    return {first:after+1,last:through,...stats(us,w.targetFps)};
  }
  const whole=section(begin.frame,w.last);
  for(const [key,value] of Object.entries(whole))assert.equal(w[key],value,key);
  assert.equal(sha(values.slice(w.first-2,w.last-1).join('\n')+'\n'),w.traceHash);
  const segments={
    beforeRight:section(begin.frame,right.frame),
    rightToLeft:section(right.frame,left.frame),
    leftToEnd:section(left.frame,w.last)
  };
  for(const key of ['totalUs','frames']){
    assert.equal(Object.values(segments).reduce((n,s)=>n+s[key],0),whole[key]);
  }
  const input=[ [right,rEnd],[left,lEnd] ].map(([on,off])=>{
    assert.equal(off.frame-on.frame,10);
    const {frames,totalUs}=section(on.frame,off.frame);
    return {direction:on.name,frames,fromBeginMs:on.ms-begin.ms,heldMs:off.ms-on.ms,
      presentIntervalUs:totalUs};
  });
  return {input,segments,whole};
}

// Account for time spent between attempts without treating any refused
// frame as another image candidate. This is an interval, not a camera pose.
export function wakeHistory(actions,info,values){
  const i=actions.findIndex(a=>a.seq===2&&a.action==='wake');
  assert(i>0&&actions[0].action==='player');
  const accepted=actions[i].before;
  assert.deepEqual(accepted,info.shots.map(x=>x.frame));
  assert.equal(i===1,info.firstAttempt);
  assert(accepted.length===2&&accepted[0]<accepted[1]&&accepted[1]<=values.length+1);
  const refused=[];
  let last=0;
  for(const a of actions.slice(1,i)){
    assert(a.sent===false&&typeof a.reason==='string');
    assert(Array.isArray(a.observed)&&a.observed.length===2&&a.observed.every(Number.isSafeInteger));
    const [x,y]=a.observed;
    assert(last<x&&x<y&&y<accepted[0]);
    refused.push({frames:[x,y],reason:a.reason});
    last=y;
  }
  const first=refused[0]?.frames[0]??accepted[0];
  const firstToAcceptedUs=values.slice(first-1,accepted[0]-1).reduce((n,dt)=>{
    assert(Number.isSafeInteger(dt)&&dt>0&&Number.isSafeInteger(n+dt));
    return n+dt;
  },0);
  return {refused,accepted,firstToAcceptedUs};
}

async function loadMinute(id,info){
  const result=await reviewMinute(id);
  const {run,arm,folder,req,file}=location(id);
  const seed=JSON.parse(read(join(folder,'seed-'+arm+'.json')));
  assert.equal(info.id,id);
  assert.deepEqual(seed,{slots:req.slots,digest:req.inputSha256,fullDigest:req.fullDigest});
  assert.equal(seed.fullDigest,info.seed);
  assert.equal(seed.fullDigest,result.save);
  assert.equal(req.sha256,result.exe);
  const data=read(join(run,'frametimes.us'));
  const log=read(join(run,'play.log.err'));
  assert.equal(sha(log),result.logHash);
  const values=data.toString().trimEnd().split(/\r?\n/).map(Number);
  const trace=phases(result,values);
  const actions=read(file).toString().trimEnd().split(/\r?\n/).map(JSON.parse);
  const wake=wakeHistory(actions,info,values);
  return {id,exe:result.exe,logSHA256:result.logHash,framesSHA256:sha(data),seed,
    wake,
    observed:{
      environment:{gameTime:null,clockFrozen:null,weather:null,weatherLocked:null,
        gameSpeed:null,trafficDensity:null,pedestrianDensity:null},
      player:{xyz:null,heading:null},camera:{xyz:null,yaw:null,pitch:null,fov:null}
    },...trace};
}

export function compareInputs(a,b){
  assert.equal(a.length,2);
  assert.equal(b.length,2);
  return a.map((x,i)=>{
    const y=b[i];
    assert.equal(x.direction,y.direction);
    return {direction:x.direction,sameFrameCount:x.frames===y.frames,
      onsetDeltaMs:y.fromBeginMs-x.fromBeginMs,durationDeltaMs:y.heldMs-x.heldMs};
  });
}

// Keep the original still-image vetoes. No accepted camera match is possible
// from these logs, even if future pre-wake PNGs qualify as candidates.
export async function audit(ids){
  assert.equal(ids.length,2);
  const preWake=await alignment(ids);
  const runs=[];
  for(const [i,id] of ids.entries()) runs.push(await loadMinute(id,preWake.inputs[i]));
  const [a,b]=runs;
  return {
    scope:'Recorded inputs and Present intervals only. Null means not observed. Input events do not establish rendered motion.',
    runs,preWake,
    comparison:{sameExe:a.exe===b.exe,sameSlotVersions:isDeepStrictEqual(a.seed.slots,b.seed.slots),
      sameInputDigest:a.seed.digest===b.seed.digest,
      firstToAcceptedDeltaUs:b.wake.firstToAcceptedUs-a.wake.firstToAcceptedUs,
      sameFullDigest:a.seed.fullDigest===b.seed.fullDigest,inputsBminusA:compareInputs(a.input,b.input),
      environment:'unobserved',playerLocation:'unobserved',cameraPath:'unobserved',
      preWakeStatus:preWake.pairs[0].status,matchedScene:false}
  };
}

export function excluded44(){
  const data=read(join(base,'reports/vram/lmb-quality44/incident-44.json'));
  const digest=sha(data);
  assert.equal(digest,'8dfd99a12f764e73cb6548d1e87ab5febf3fb1e0ff30d153c2e74a7216f702d1');
  const incident=JSON.parse(data);
  assert.equal(incident.completed,false);
  assert.equal(incident.window,null);
  return {id:incident.trial,incidentSHA256:digest,exitCode:'0x'+incident.exit.code.toString(16),
    reason:'No completed minute',window:null};
}

if(import.meta.main){
  const ids=process.argv.slice(2);
  const output=ids.length?await audit(ids):{...await audit(['lmb-pad-42','lmb-pad-43']),excluded:[excluded44()]};
  console.log(JSON.stringify(output,null,2));
}
