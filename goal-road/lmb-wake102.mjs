// Read-only reconstruction of the polling floor and the first wake report.
// All times are integer milliseconds relative to the same world-ready event.
// This module cannot request or authorize input. Additional live checks apply.
import assert from 'node:assert/strict';

export function wakeFloor(arm,steps){
  return arm==='pad-102'&&steps.length===1&&steps[0]==='player'?17000:22000;
}

const freshnessMs=4600,stableMs=950;
export function replayWake({arm,firstWakeMs,gameplayMs=null,commandMs=null}){
  assert(arm==='pad-101'||arm==='pad-102');
  assert(Number.isSafeInteger(firstWakeMs)&&firstWakeMs>=0);
  for(const time of [gameplayMs,commandMs]){
    if(time!==null)assert(Number.isSafeInteger(time)&&time>=0);
  }
  const floorMs=wakeFloor(arm,['player']);
  const expiresMs=firstWakeMs+freshnessMs;
  const startMs=Math.max(floorMs,firstWakeMs);
  const earliestMs=startMs+stableMs;
  assert(Number.isSafeInteger(expiresMs)&&Number.isSafeInteger(earliestMs));
  // Freshness includes 4600 ms. Gameplay already owns the view at its timestamp.
  const inside=t=>t>=earliestMs&&t<=expiresMs&&(gameplayMs===null||t<gameplayMs);
  return {floorMs,expiresMs,startMs,earliestMs,
    fitsFirstReport:inside(earliestMs),
    observedWithinWindow:commandMs===null?null:inside(commandMs)};
}
