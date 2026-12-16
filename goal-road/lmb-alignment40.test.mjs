import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {location} from './pilot-review.mjs';
import {parseDrive} from './drive.mjs';
import {read} from './vram-package.mjs';
import {makeWakeSlot,shutter,screen} from './lmb-alignment40.mjs';

test('two-sided Present reconstruction uses one-indexed intervals and rejects gaps',()=>{
 const values=Array.from({length:80},(_,i)=>(i+1)*1000);
 const marks=[{frame:5,ms:200},{frame:66,ms:200+35*61+2}];
 assert.deepEqual(shutter(7,marks,values),{frame:7,loMs:211,hiMs:213});
 assert.throws(()=>shutter(66,marks,values));
 assert.throws(()=>shutter(7,[marks[0],{...marks[1],frame:67}],values));
 assert.throws(()=>shutter(7,[marks[0],{...marks[1],ms:2400}],values));
 values[40]=0;assert.throws(()=>shutter(7,marks,values));
});
test('neither slot can supply detail if either fails, modes differ, or the wake was retried',()=>{
 const a={id:'A',route:'quality',seed:'same',firstAttempt:true,
   shots:[{frame:100,loMs:23610,hiMs:23614},{frame:135,loMs:24450,hiMs:24451}]};
 const good={status:'candidate_only',geometryCandidate:true,lightCandidate:true,failures:[],
   summary:{matched:12,displaced:0},detail:[1]};
 const b={...a,id:'B'};
 assert.equal(screen(a,b,[good,good]).status,'candidate_only');
 for(const x of [{route:'native'},{firstAttempt:false},{seed:'other'},
   {shots:[a.shots[0],{frame:135,loMs:24500,hiMs:24501}]},
   {shots:[{...a.shots[0],loMs:23599},a.shots[1]]}]){
   const out=screen(a,{...b,...x},[good,good]);
   assert.equal(out.status,'rejected');assert.equal(out.detail,null);
 }
 for(const x of [{geometryCandidate:false},{lightCandidate:false},{failures:['local_light_or_motion']}]){
   assert.equal(screen(a,b,[good,{...good,...x}]).detail,null);
   assert.equal(screen(a,b,[{...good,...x},good]).detail,null);
 }
});
test('replay only stored log prefixes at fixed offsets, never issue any command',()=>{
 for(const n of [29,31,32,37,38]){
   const {run,req}=location('lmb-pad-'+n);
   const log=read(join(run,'play.log.err')).toString();
   const lines=log.split(/\r?\n/),epoch=Date.parse(parseDrive(log).renderReady.at);
   const at=t=>{
     const end=lines.findIndex(x=>Date.parse(x.split(' ')[0])>epoch+t);
     assert(end>0);return lines.slice(0,end).join('\n')+'\n';
   };
   const arm=()=>makeWakeSlot(req.sha256);
   const slot=arm();
   for(const t of [22000,22400,22800,23200])assert.equal(slot(at(t),epoch+t),'wait');
   assert.equal(slot(at(23600),epoch+23600),'due');
   assert.throws(()=>slot(at(23601),epoch+23601));
   assert.equal(arm()(at(23600),epoch+23600),'expired','no stable observation history');
   assert.equal(arm()(at(23621),epoch+23621),'expired');
   const fault=arm();
   assert.throws(()=>fault(at(22000)+'Jjamppong QA stopped\n',epoch+22000));
   assert.throws(()=>fault(at(22001),epoch+22001));
 }
});
