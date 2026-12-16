import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {anchorEnv,anchorRequest,profileEngine,exactEngine} from './pilot-quality.mjs';
import {assertSafeSubmission} from './water-run.mjs';
import {validate} from './water-pilot.mjs';
import {arm28} from './lmb-28-arm.mjs';

const control=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-21.json')));
const req={...control,balance:arm28,heapScatter:true};
const paths={data:'data',cache:'cache',trace:'trace',frames:'frames'};
const baseline={...anchorEnv(paths,{LARP_HEAP_SCATTER:'yes',larp_heap_scatter:'1'},profileEngine),
 JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const env={...baseline,LARP_HEAP_SCATTER:'1'};

test('28 keeps the verified 21 request and switches only heap scatter in the child',()=>{
 assert.equal(arm28,'lmb-pad-28');
 assert(!Object.keys(baseline).some(k=>/^LARP_HEAP_SCATTER$/i.test(k)));
 for(const [k,v] of Object.entries(anchorRequest(profileEngine)))
   if(!['balance','qaPad'].includes(k))assert.deepEqual(v,control[k],k);
 validate(control.balance,control);
 assertSafeSubmission(baseline,control);
 validate(arm28,req);
 assertSafeSubmission(env,req);
});

test('28 isolates the profile, QA controls, save and original replacement folder',()=>{
 const {heapScatter,...missing}=req;
 for(const bad of [missing,{...req,heapScatter:1},{...req,heapScatter:false},{...req,verified:{...req.verified,source:'bad'}},
   {...req,sha256:exactEngine},{...req,slots:{...req.slots,SARC0015:'v456'}},{...req,shaderProfile:'*=standard'},
   {...req,quadReuse:'x'},{...req,sharedHit:'x'},{...req,zeroProduct:'x'},{...req,qaDrive:true},
   {...req,memory:{...req.memory,LARP_HEAP_SCATTER:'1'}},{...req,balance:control.balance}]){
   assert.throws(()=>validate(bad.balance,bad));
   assert.throws(()=>assertSafeSubmission(env,bad));
 }
 assert.throws(()=>assertSafeSubmission(env,control));
 for(const bad of [baseline,{...env,LARP_HEAP_SCATTER:'on'},{...env,LARP_HEAP_SCATTER:'0'},
   {...env,larp_heap_scatter:'1'},{...env,LARP_SHADER_PROFILES:'*=standard'},
   {...env,LARP_SHADER_REPLACE:'other'},{...env,LARP_SEND_AS_PREPARED:'live'}])
   assert.throws(()=>assertSafeSubmission(bad,req));
});
