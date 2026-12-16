import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowed,permit,validate,plan,cameraReady,target} from './water-pilot.mjs';
import {engine} from './water-run.mjs';
import {playerHash} from './launch.mjs';
const ready='2026-12-15T14:43:01.000Z  INFO larp_hle::modules::gameinput::bench: Jjamppong QA pad ready\n';
test('Latest internal camera state must be recent and affirmative',()=>{
 const ok=ready.replace('Jjamppong QA pad ready','Jjamppong isolated camera v1 frame=51 can_pan=true why="ok"');
 const blocked=ok.replace('true','false').replace('"ok"','"menu_or_pause"');
 const now=Date.parse(ok.slice(0,24));
 assert(cameraReady(ok,now+1900));
 for(const line of [ready,blocked,ok+blocked,ok.slice(0,-1)])assert(!cameraReady(line,now));
 assert(!cameraReady(ok,now+5000));assert(!cameraReady(ok,now-10));
 assert.equal(target('lmb-pad-1').arm,'pad-1');
 assert.throws(()=>target('lmb-../pad-1'));
});
const msg=s=>'2026-12-15T14:43:02.000Z  INFO larp_hle::modules::gameinput::bench: Jjamppong QA '+s+'\n';
const pair=msg('started seq=1 id=45 frame=46 action=Player')+msg('released seq=1 frame=50 interrupted=false');
test('Only confirmed pre-input focus denials can be recovered, without renumbering',()=>{
 const log=ready+msg('refused seq=1 frame=23 reason="unfocused"');
 const history=['20 player\n'];
 assert.equal(permit('player',log,history,a,b),2);
 for(const s of ['manual_input','keys','pad','player_used','player_mismatch','holding','png_stale'])
   assert.throws(()=>permit('player',log.replace('unfocused',s),history,a,b));
 assert.throws(()=>permit('player',log+pair,history,a,b));
 const two=log+pair.replaceAll('seq=1','seq=2');
 const steps=[...history,'45 player\n'];
 assert.throws(()=>plan(two,steps,'player'));
 assert.deepEqual(plan(two,steps,'pan-left'),{seq:3,previous:45});
 assert.throws(()=>plan(two.replace('interrupted=false','interrupted=true'),steps,'pan-left'));
});
const a={id:33,digest:playerHash},b={id:45,digest:playerHash},other={id:54,digest:'other'};
const req={qaPad:true,qaDrive:false,sha256:engine,playerHash,mode:'off',cap:30,rt:'hardware',fg:false,capture:true,output:[3840,2160],balance:'water-pad-1'};
test('Water pilot requires the pinned opt-in run',()=>{
  validate('pad-1',req);
  for(const patch of [{qaPad:false},{qaDrive:true},{sha256:''},{cap:60},{output:[2560,1440]},{balance:'water-control'}])
    assert.throws(()=>validate('pad-1',{...req,...patch}));
  for(const id of ['pad-0','pad-1/..','../pad-1','control','pad-100'])assert.throws(()=>validate(id,req));
});
test('PLAYER requires two distinct recognized captures and no prior step',()=>{
 assert.equal(permit('player',ready,[],a,b),1);
 for(const [x,y] of [[a,a],[b,a],[a,other],[{...a,digest:'other'},b]])
   assert.throws(()=>permit('player',ready,[],x,y));
 assert.throws(()=>permit('player',ready+pair,['45 player\n'],{...a,id:60},{...b,id:72}));
});
test('No step after rejection, stale sequence, stop or device failure',()=>{
 for(const log of ['',ready+msg('refused seq=1 frame=50'),ready+msg('stopped'),ready+'GPU page fault\n',ready+pair])
   assert.throws(()=>permit('player',log,[],a,b));
 assert.throws(()=>permit('player',ready,['33 player\n'],a,b));
});
test('Water pilot excludes drive and menu actions and motion before world',()=>{
 for(const operation of ['drive-12','confirm','A','down','trigger','script'])assert(!allowed.includes(operation));
 for(const operation of allowed.slice(1))assert.throws(()=>permit(operation,ready,[],other,{...other,id:60}));
});
test('Pan can follow a verified release and a built world with RT activity',()=>{
 const world=ready+pair+"2026-12-15T14:43:28.100Z  INFO larp_gpu::pipeline::make: pipelines: the title's render phases are built, it was held until every queued pipeline was made\n"+
   '2026-12-15T14:43:38.100Z  INFO larp_gpu::water_interval: Jjamppong water interval v1 through=248 rt_valid=true builds=11 tops=8\n';
 assert.equal(permit('pan-right',world,['45 player\n'],other,{...other,id:65}),2);
 assert.throws(()=>permit('pan-right',world.replace('tops=8','tops=0'),['45 player\n'],other,{...other,id:65}));
 assert.throws(()=>permit('pan-right',world.replace('interrupted=false','interrupted=true'),['45 player\n'],other,{...other,id:65}));
});
