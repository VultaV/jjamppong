import test from 'node:test';
import assert from 'node:assert/strict';
import {repeated} from './lmb-repeat96.mjs';

function sample(n){
 const id='lmb-pad-'+n;
 const counts={reports:1,siteDrops:0,ownerRejected:0,refused:0};
 return {id,request:{balance:id,seed:'one',cap:30},proof:{prior:3,release:{counts:{submit:1}}},
   totals:{before:{...counts},overlap:{...counts}},metrics:{id,fps:29,low1Fps:26},
   start:n===95?'2026-12-16T10:00:00Z':'2026-12-16T10:10:00Z',
   end:n===95?'2026-12-16T10:04:00Z':'2026-12-16T10:14:00Z',
   logSHA256:String(n).repeat(32),traceSHA256:String(n-1).repeat(32),framesSHA256:String(n-2).repeat(32)};
}
test('repeatability does not imply same scene or a speedup',()=>{
 const result=repeated(sample(95),sample(96));
 assert.equal(result.checkedSelections,6);
 assert.equal(result.performanceComparison,null);
 assert(!result.bothRatesBothRuns&&result.runs.every(r=>r.lowMet&&!r.averageMet));
});
test('both thresholds must hold independently on both runs',()=>{
 const a=sample(95),b=sample(96);
 a.metrics.fps=30;b.metrics.fps=30;
 b.metrics.low1Fps=25;assert(repeated(a,b).bothRatesBothRuns);
 b.metrics.low1Fps=24.99;assert(!repeated(a,b).bothRatesBothRuns);
});
test('reject log reuse, overlapping sessions and changed settings',()=>{
 const a=sample(95);
 for(const k of ['logSHA256','traceSHA256','framesSHA256','start','end','id']){
  const b=sample(96);b[k]=a[k];assert.throws(()=>repeated(a,b));
 }
 for(const k of ['seed','cap','balance']){
  const b=sample(96);b.request[k]='other';assert.throws(()=>repeated(a,b));
 }
});
for(const period of ['before','overlap']){
 test('missing coverage or any RT guard events in '+period+' invalidate repeat',()=>{
  for(const k of ['reports','siteDrops','ownerRejected','refused']){
   const b=sample(96);b.totals[period][k]=k==='reports'?0:1;
   assert.throws(()=>repeated(sample(95),b));
  }
 });
}
test('no successful selection or no delayed submission is inconclusive',()=>{
 const b=sample(96);b.proof.prior=0;assert.throws(()=>repeated(sample(95),b));
 const a=sample(95);a.proof.release.counts.submit=0;assert.throws(()=>repeated(a,sample(96)));
});
