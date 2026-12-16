import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {stats} from './pilot-pair.mjs';
import {audit,phases,wakeHistory,excluded44} from './bogdy-scene.mjs';
import {location} from './pilot-review.mjs';
import {makeWakeSlot} from './lmb-alignment40.mjs';
import {parseDrive} from './drive.mjs';

const saved=(dir,name)=>JSON.parse(read(join(base,'reports/vram',dir,name+'.json')));
function sample(){
  const events=['armed','begin','right','right_end','left','left_end','done'].map((name,i)=>({
    name,frame:[1,21,221,231,371,381,641][i],ms:[0,2000,22000,23000,37000,38000,64000][i]
  }));
  const us=Array(600).fill(100000);
  us[199]=90000;us[200]=110000;
  const window={first:22,last:621,...stats(us,30),traceHash:sha(us.join('\n')+'\n')};
  return {review:{events,window},values:[...Array(20).fill(1),...us,999999]};
}

test('boundaries are exclusive on the left, no tail or leading sample leaks into the minute',()=>{
  const {review,values}=sample();
  const {segments:s,whole}=phases(review,values);
  assert.equal(s.beforeRight.totalUs,19990000);
  assert.equal(s.rightToLeft.totalUs,15010000);
  assert.equal(s.leftToEnd.totalUs,25000000);
  assert.equal(whole.low1Us,610000);
  assert.equal(whole.low1Count,6);
});

test('reject incomplete, shifted or malformed intervals and missing commands',()=>{
  const {review,values}=sample();
  assert.throws(()=>phases({...review,window:null},values));
  assert.throws(()=>phases(review,values.slice(0,-2)));
  assert.throws(()=>phases(review,values.with(221,0)));
  assert.throws(()=>phases(review,values.with(219,110000).with(220,90000)),/equal/);
  assert.throws(()=>phases({...review,events:review.events.slice(1)},values));
  review.events[3].frame++;
  assert.throws(()=>phases(review,values));
});

test('refusal is kept separate and cannot be upgraded into a successful capture',()=>{
  const player={action:'player'},wake={action:'wake',seq:2,before:[6,7]};
  const actions=[player,{observed:[2,4],sent:false,reason:'motion'},wake];
  const info={firstAttempt:false,shots:[{frame:6},{frame:7}]};
  const values=[1,2,3,4,5,6,7];
  assert.equal(wakeHistory(actions,info,values).firstToAcceptedUs,14);
  assert.equal(wakeHistory([player,wake],{...info,firstAttempt:true},values).firstToAcceptedUs,0);
  assert.throws(()=>wakeHistory(actions,{...info,firstAttempt:true},values));
  assert.throws(()=>wakeHistory(actions,{...info,shots:[{frame:2},{frame:4}]},values));
  actions[1].sent=true;
  assert.throws(()=>wakeHistory(actions,info,values));
});

test('replay only log prefixes at scheduled times on 42 and 43 without issuing input',()=>{
  for(const n of [42,43]){
    const {req,run}=location('lmb-pad-'+n);
    const log=read(join(run,'play.log.err')).toString();
    const epoch=Date.parse(parseDrive(log).renderReady.at);
    const lines=log.split(/\r?\n/);
    const prefix=t=>{
      const end=lines.findIndex(l=>Date.parse(l.split(' ')[0])>epoch+t);
      assert(end>0);
      return lines.slice(0,end).join('\n')+'\n';
    };
    const slot=makeWakeSlot(req.sha256);
    for(const t of [22000,22400,22800,23200])assert.equal(slot(prefix(t),epoch+t),'wait');
    assert.equal(slot(prefix(23600),epoch+23600),'due');
    assert.throws(()=>slot(prefix(23601),epoch+23601));
    assert.equal(makeWakeSlot(req.sha256)(prefix(23600),epoch+23600),'expired');
  }
});

test('original minutes and PNG decisions survive the new breakdown, including both retries',async()=>{
  const a=await audit(['lmb-pad-42','lmb-pad-43']);
  assert.deepEqual(a.preWake,saved('lmb-reflection','alignment-42-43'));
  assert.equal(a.comparison.preWakeStatus,'rejected');
  assert.equal(a.comparison.matchedScene,false);
  assert.equal(a.comparison.sameSlotVersions,true);
  assert.equal(a.comparison.sameInputDigest,false);
  assert.equal(a.comparison.firstToAcceptedDeltaUs,-511542);
  assert.deepEqual(a.comparison.inputsBminusA.map(x=>x.durationDeltaMs),[-7,5]);
  for(const [i,r] of a.runs.entries()){
    assert.equal(r.observed.camera.fov,null);
    assert.equal(r.observed.environment.weather,null);
    assert.equal(r.wake.refused.length,1);
    const dir=i?'lmb-reflection':'lmb-triple',n=42+i;
    const metrics=saved(dir,'metrics-'+n);
    assert.equal(r.framesSHA256,metrics.framesSHA256);
    assert.equal(r.logSHA256,metrics.logSHA256);
    const recorded=saved(dir,'review-'+n);
    for(const [key,value] of Object.entries(r.whole))assert.equal(value,recorded.window[key]);
  }
  assert.deepEqual({...a,excluded:[excluded44()]},saved('bogdy','scene-42-43'));
});

test('no frame rates are extrapolated from the world-load failure',()=>{
  assert.equal(excluded44().exitCode,'0x887a0005');
  assert.equal(excluded44().window,null);
});
