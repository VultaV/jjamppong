import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {quadPackage,quadInputs,interfaceParts} from './lmb-quad-pack.mjs';
import {assertSafeSubmission} from './water-run.mjs';
import {playerHash} from './launch.mjs';
import {anchorEnv,anchorRequest,profileEngine,profileSource} from './pilot-quality.mjs';
test('25 changes just the two GI gathers with matching shader interfaces',()=>{
 const {folder,receipt}=quadPackage();
 assert.equal(receipt,'7f4c523522bcfae4242e243e6a51f007948eb1f23521a200c611060dd0dbf096');
 assert.equal(folder,join(base,'variants','lmb-quad-25'));
 const rows=quadInputs();
 assert.equal(rows.length,2);
 for(const {file,abi} of rows){
   const b=read(join(folder,file));
   assert.deepEqual(interfaceParts(b),abi);
   assert.throws(()=>interfaceParts(b.subarray(0,b.length-1)));
   const bad=Buffer.from(b);bad.writeUInt32LE(b.length,32);
   assert.throws(()=>interfaceParts(bad));
 }
});
test('25 requires paired receipt, unmodified profile and shader folder',()=>{
 const {folder,receipt}=quadPackage();
 const job={...anchorRequest(profileEngine),balance:'lmb-pad-25',qaPad:true,isolatedPad:true,quadReuse:receipt,
   waterReport:true,parkedFixture:'v457',playerHash,lmbReport:true,verified:{engine:profileEngine,source:profileSource}};
 const baseEnv={...anchorEnv({data:'d',trace:'t',cache:'c',frames:'f'},{},profileEngine),
   JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
 const env={...baseEnv,LARP_SHADER_REPLACE:folder};
 assertSafeSubmission(env,job);
 assert.throws(()=>assertSafeSubmission(baseEnv,job));
 const {quadReuse,...other}=job;
 assert.throws(()=>assertSafeSubmission(env,other));
 for(const changes of [{quadReuse:'0'.repeat(64)},{balance:'lmb-pad-21'},{zeroProduct:receipt},{fg:true},{rt:'off'}])
   assert.throws(()=>assertSafeSubmission(env,{...job,...changes}));
 assert.throws(()=>assertSafeSubmission({...env,larp_shader_replace:folder},job));
});
