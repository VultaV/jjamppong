import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowed,cameraReady,permit,plan,wakeReady} from './water-pilot.mjs';
import {playerHash} from './launch.mjs';

const base=Date.parse('2026-12-15T15:00:00Z');
const stamp=ms=>new Date(base+ms).toISOString();
const entry=(ms,msg)=>stamp(ms)+'  INFO larp_hle::modules::gameinput::bench: Jjamppong '+msg+'\n';
const qa=(ms,msg)=>entry(ms,'QA '+msg);
const ready=qa(0,'pad ready');
const pair=(seq,id,action,n,ms)=>qa(ms-100,'started seq='+seq+' id='+id+' frame='+(id+1)+' action='+action)+
  qa(ms,'released seq='+seq+' frame='+(id+1+n)+' interrupted=false');
const loaded=ready+pair(1,45,'Player',4,1000)+
  stamp(1500)+"  INFO larp_gpu::pipeline::make: pipelines: the title's render phases are built, it was held until every queued pipeline was made\n"+
  stamp(2000)+'  INFO larp_gpu::water_interval: Jjamppong water interval v1 through=55 rt_valid=true builds=1 tops=1\n';
const wake=entry(4000,'isolated wake v1 frame=91 can_wake=true can_nudge=false director="non_gameplay"');
const nudge=entry(8000,'isolated wake v1 frame=180 can_wake=false can_nudge=true director="gameplay"');
const camera=entry(12000,'isolated camera v1 frame=225 can_pan=true why="ok"');
const woken=loaded+wake+pair(2,105,'Wake',4,5000);
const nudged=woken+nudge+pair(3,190,'Nudge',5,9000);
const pan=pair(2,105,'PanRight',10,5000);
const one=['45 player\n'],two=[...one,'105 wake\n'],three=[...two,'190 nudge\n'];
const shot=id=>({id,digest:'world-'+id});

test('Only the isolated lab may wake from a released PLAYER and nudge once after Wake',()=>{
  assert.deepEqual(allowed,['player','pan-left','pan-right','tilt-up','tilt-down','walk','back','strafe-left','strafe-right']);
  assert.equal(permit('wake',loaded+wake,one,shot(100),shot(105),true,base+4050),2);
  assert.equal(permit('nudge',woken+nudge,two,shot(185),shot(190),true,base+8050),3);
  assert.equal(permit('pan-right',nudged+camera,three,shot(230),shot(236),true,base+12050),4);
  assert.equal(permit('pan-left',woken+camera,two,shot(230),shot(236),true,base+12050),3);
  assert.throws(()=>plan(loaded,one,'wake'));
  assert.throws(()=>plan(woken,two,'nudge'));
  assert.throws(()=>plan(woken,two,'pan-right'));
  for(const [log,steps,act] of [[ready,[],'wake'],[ready,[],'pan-right'],[loaded,one,'nudge'],
      [loaded,one,'walk'],[loaded,one,'drive-12'],[woken,two,'wake'],[nudged,three,'nudge'],
      [nudged,three,'wake'],[loaded+pan,[...one,'105 pan-right\n'],'wake'],
      [woken+pair(3,190,'TiltUp',5,9000),[...two,'190 tilt-up\n'],'nudge']]){
    assert.throws(()=>plan(log,steps,act,true));
  }
});

test('Rejected, interrupted or undersized steps and orphan acknowledgments cannot authorize movement',()=>{
  for(const log of [loaded, woken.replace('action=Wake','action=Player'),woken.replace('frame=110','frame=109'),
    woken.replace('interrupted=false','interrupted=true'), woken+qa(5300,'stopped'),
    woken+qa(5400,'refused seq=3 frame=123 reason="menu_or_pause"'),woken+'GPU page fault\n',
    woken+'DXGI_ERROR_DEVICE_HUNG\n', woken.slice(0,-1)]){
    assert.throws(()=>plan(log,two,'nudge',true));
  }
  assert.throws(()=>plan(nudged.replace('frame=196','frame=195'),three,'tilt-up',true));
  assert.throws(()=>plan(ready+qa(1000,'refused seq=1 frame=47 reason="idle_short"'),one,'wake',true));
});

test('Wake advertisements must be exclusive, fresh, post-release and from an eligible director',()=>{
  assert(wakeReady(loaded+wake,'wake',base+4000));
  assert(wakeReady(loaded+wake.replace('non_gameplay','gameplay'),'wake',base+4000));
  assert(!wakeReady(loaded+wake,'nudge',base+4000));
  assert(!wakeReady(loaded+wake,'player',base+4000));
  assert(!wakeReady(loaded+wake,'wake',base+8601));
  assert(!wakeReady(loaded+wake.replace(stamp(4000),stamp(3500)),'wake',base+3999));
  for(const line of [wake.slice(0,-1),wake.replace('true','false'),wake.replace('false','true'),
    wake.replace('non_gameplay','cinematic'),wake.replace('non_gameplay','unknown'),
    wake.replace('frame=91','frame=50'),wake.replace('frame=91','frame=x'),wake.replace('v1','v2')]){
    assert(!wakeReady(loaded+wake+line,'wake',base+4050));
  }
  assert(!wakeReady(woken,'wake',base+8000));
  const menu=entry(4020,'isolated camera v1 frame=92 can_pan=false why="menu_or_pause"');
  assert(!wakeReady(loaded+wake+menu,'wake',base+4050));
  assert(!wakeReady(woken+nudge,'nudge',base+7999));
});

test('A former affirmative pan cannot mask a release, torn record or malformed update',()=>{
  const now=base+12050;
  assert(cameraReady(nudged+camera,now));
  assert(!cameraReady(nudged+camera.replace('frame=225','frame=196'),now));
  assert(!cameraReady(nudged+camera+pair(4,230,'PanLeft',10,12040),now));
  for(const line of [camera.slice(0,-1),camera.replace('true','false'),camera.replace('why="ok"','why="menu_or_pause"'),
    camera.replace('frame=225','frame=oops'),camera.replace('v1','v2'),qa(12049,'stopped')]){
    assert(!cameraReady(nudged+camera+line,now));
  }
});

test('Advertising Wake alone cannot replace RT evidence, world frames or the prior release',()=>{
  const go=(log,a,b)=>permit('wake',log,one,a,b,true,base+4050);
  for(const log of [loaded,loaded+wake.replace('true','false'),loaded.replace('tops=1','tops=0')+wake,
    loaded.replace('interrupted=false','interrupted=true')+wake])assert.throws(()=>go(log,shot(100),shot(105)));
  assert.throws(()=>go(loaded+wake,{id:100,digest:playerHash},shot(105)));
  assert.throws(()=>go(loaded+wake,shot(105),shot(105)));
});
