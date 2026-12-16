import test from 'node:test';
import assert from 'node:assert/strict';
import {focusReady,wakeFloor} from './lmb-focus103.mjs';
const t=Date.parse('2026-12-16T21:00:00Z');
const line=(ms,msg)=>new Date(t+ms).toISOString()+'  INFO larp_hle::modules::gameinput::bench: Jjamppong '+msg+'\n';
const release=line(0,'QA released seq=6 frame=100 interrupted=false');
const focus=(time,frame,stable=time)=>line(time,'minute focus v1 frame='+frame+' focused=true stable_ms='+stable);
const a=focus(1200,135),b=focus(1600,147),ok=release+a+b;
test('requires two recent, monotonic observations after the six-step prefix',()=>{
  assert(focusReady(ok,t+1650));
  for(const bad of [a+b,release+b,release+b+a,release+a+a,release+a+focus(1600,135),ok.replace('false','true')])
    assert(!focusReady(bad,t+1650));
});
test('revocation, stop and partial messages veto old permits',()=>{
  for(const s of ['minute focus v1 frame=149 focused=false stable_ms=0','minute focus v1 frame=', 'QA stopped frame=149'])
    assert(!focusReady(ok+line(1700,s),t+1701));
  assert(!focusReady(ok.trimEnd(),t+1600));
});
test('a focus reset, stale pair or clock mismatch cannot arm a minute',()=>{
  for(const now of [t+1599,t+2501,NaN])assert(!focusReady(ok,now));
  for(const n of [0,1499,9999])assert(!focusReady(release+a+focus(1600,147,n),t+1600));
  assert(!focusReady(release+focus(200,110)+b,t+1600));
});
test('earlier wake observation never applies to a fallback, prior arm or unknown ID',()=>{
  for(const id of ['pad-102','pad-103','pad-104']){
    assert.equal(wakeFloor(id,['player']),17000);
    assert.equal(wakeFloor(id,['player','wake']),22000);
  }
  for(const id of ['pad-101','pad-103/','pad-95','pad-105','pad-0102',''])assert.equal(wakeFloor(id,['player']),22000);
});
