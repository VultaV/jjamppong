import assert from 'node:assert/strict';
import test from 'node:test';
import {minuteWindow} from './pilot-minute-review.mjs';
import {minuteEngine,minuteSource,minuteEnv,minuteRequest,minutePackage} from './pilot-quality.mjs';
import {join} from 'node:path';
import {validate} from './water-pilot.mjs';
import {playerHash} from './launch.mjs';
import {assertSafeSubmission} from './water-run.mjs';

test('the minute route pins submission, renderer, safety settings and clean capture flags',()=>{
 const e=minuteEnv({data:'d',cache:'c',frames:'f',trace:'t'},{JJAM_QA_DRIVE:'1',LARP_CAPTURE_WORLD:'1',LARP_SEND_AS_PREPARED:'1'});
 assert.equal(e.LARP_SEND_AS_PREPARED,'0');
 assert.equal(e.LARP_CAPTURE_WORLD,undefined);
 assert.equal(e.LARP_FSR_PATH,join(minutePackage,'fsr'));
 assert.equal(e.LARP_CAPTURE_FULLRES,'1');
 assert.equal(e.JJAM_QA_DRIVE,undefined);
 const request={...minuteRequest(),balance:'lmb-pad-13',qaPad:true,playerHash,waterReport:true,
   parkedFixture:'v457',lmbReport:true,isolatedPad:true,verified:{engine:minuteEngine,source:minuteSource}};
 assert.throws(()=>assertSafeSubmission(e,request));
 assertSafeSubmission({...e,JJAM_QA_MINUTE:'1',JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457'},request);
 validate('lmb-pad-13',request);
 for(const diff of [{tracePreset:'submission-plan'},{fg:true},{minuteProtocol:2},{tileLog:false},{verified:{engine:minuteEngine}}])
   assert.throws(()=>validate('lmb-pad-13',{...request,...diff}));
});
const prefix=ms=>new Date(1800000000000+ms).toISOString()+'  INFO larp_hle::modules::gameinput::bench: Jjamppong ';
const qa=s=>prefix(0)+'QA '+s+'\n';
const sequence=[['armed',0],['begin',2000],['right',22000],['right_end',22250],['left',37000],['left_end',37250],['done',64000]];
const session=qa('pad ready')+Array.from({length:6},(_,i)=>qa('started seq='+(i+1))+qa('released seq='+(i+1))).join('')+
 qa('started seq=7 id=98 frame=100 action=CameraMinute')+
 sequence.map(([name,ms])=>prefix(ms)+'camera minute v1 event="'+name+'" frame='+(100+ms/25)+' elapsed_ms='+ms+'\n').join('')+
 qa('released seq=7 frame=2660 interrupted=false');
test('minute timing retains all intervals, vetoes PNGs, missing motion, duplicate or partial sessions',()=>{
 const t=Array(2700).fill(25000);
 const s=new Set([98,2661]);
 const w=minuteWindow(session,98,t,s);
 assert.deepEqual([w.first,w.last],[181,2580]);
 for(const frame of [101,180,200,2048,2660])assert.throws(()=>minuteWindow(session,98,t,new Set([98,frame])));
 for(const bad of [session+session,session.slice(0,-10),session.replace('frame=990','frame=989'),
   session.replace('"right"','"other"'),session.replace('false','true'),session.replace('22000','23000'),
   session.replace('CameraMinute','Player'),session.replace('id=98','id=97')])
   assert.throws(()=>minuteWindow(bad,98,t,s));
 assert.throws(()=>minuteWindow(session,98,t.slice(0,2200),s));
 assert.throws(()=>minuteWindow(session,98,t.map(n=>n+250),s));
});
