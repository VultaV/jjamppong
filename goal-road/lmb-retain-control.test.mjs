import {test} from 'node:test';
import assert from 'node:assert/strict';
import {retainStats} from './lmb-retain-stats.mjs';
import {minuteMode} from './pilot-check.mjs';
import {launchMode} from './water-auto.mjs';
import {validate} from './water-pilot.mjs';
import {anchorRequest,anchorEnv,retainEngine,retainSource,anchorEngine} from './pilot-quality.mjs';
import {assertSafeSubmission,assertReleaseAllowed} from './water-run.mjs';
import {playerHash} from './launch.mjs';
const start=Date.UTC(2026,1,1);
const stamp=s=>new Date(start+s*1000).toISOString();
const window={startUtc:stamp(5),endUtc:stamp(65)};
test('failed candidate 20 is reviewable but locked out of launches by mode and hash',()=>{
 for(const [hash,mode] of [[retainEngine,'retain'],[retainEngine,false],[anchorEngine,'retain']]){
   assert.throws(()=>assertReleaseAllowed('play',hash,mode),/relay timeout/);
 }
 assertReleaseAllowed('check',retainEngine,'retain');
 assertReleaseAllowed('play',anchorEngine,'anchor');
});
const log=Array.from({length:8},(_,i)=>stamp(i*10)+' INFO larp_gpu::host::jjam_retain: Jjamppong LMB retain v1 drains='+i+' multi='+i+' matched='+i+' uploads='+3*i+' hosts='+3*i+' retired='+i+' skipped='+2*i).join('\n');
test('timestamps only include whole counter intervals inside the measured window',()=>{
 const r=retainStats(log,window,true);
 assert.equal(r.coveredMs,50000);assert.equal(r.during.hosts,15);assert.equal(r.during.skipped,10);
 assert.equal(r.cumulative.uploads,21);
 assert.equal(retainStats('',window,false),null);
 assert.throws(()=>retainStats(log,window,false));
 for(const broken of ['',log.replace('hosts=6','hosts=5'),log.replace('matched=3','matched=9'),
    log.replace('retired=3','retired=2'),log.replace(stamp(30),stamp(20)),log.slice(0,log.lastIndexOf('\n'))])
   assert.throws(()=>retainStats(broken,window,true));
});
test('upload deduplication must be isolated from other builds',()=>{
 const paths={data:'d',cache:'c',trace:'t',frames:'f'};
 assert.equal(minuteMode('quality-retain-prepared',true,false),'retain');
 assert.equal(launchMode(true,true,false,false,false,'retain'),'retain-play');
 const job={...anchorRequest(retainEngine),balance:'lmb-pad-20',qaPad:true,playerHash,waterReport:true,
  parkedFixture:'v457',lmbReport:true,isolatedPad:true,verified:{engine:retainEngine,source:retainSource}};
 validate(job.balance,job);
 const env={...anchorEnv(paths,{JJAM_LMB_SNAPSHOT:'1'},retainEngine),JJAM_QA_MINUTE:'1',JJAM_QA_LOCAL:'1',JJAM_QA_PARKED:'v457'};
 assertSafeSubmission(env,job);
 assert.equal(env.JJAM_LMB_RETAIN,'1');
 const old=anchorEnv(paths,{jjam_lmb_retain:'1'},anchorEngine);
 assert(!Object.keys(old).some(k=>/^jjam_lmb_retain$/i.test(k)));
 for(const bad of [{retainUploads:false},{cardSnapshot:true},{sha256:anchorEngine},{rtPace:true}]){
   assert.throws(()=>validate(job.balance,{...job,...bad}));
   assert.throws(()=>assertSafeSubmission(env,{...job,...bad}));
 }
 for(const bad of [{JJAM_LMB_RETAIN:'0'},{jjam_lmb_retain:'1'},{JJAM_LMB_SNAPSHOT:'1'},{JJAM_RT_PACE:'1'}])
   assert.throws(()=>assertSafeSubmission({...env,...bad},job));
});
