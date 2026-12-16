// Validate two closed native runs. Compare startup proof, not performance.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {auditRt} from './lmb-rt84.mjs';
import {budget} from './native-budget66.mjs';
import {confirm} from './lmb-confirm95.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const digest=/^[0-9a-f]{64}$/;
const check=x=>assert.match(x,digest);
export function repeated(a,b){
 assert.equal(a.id,'lmb-pad-95');assert.equal(b.id,'lmb-pad-96');
 for(const k of ['logSHA256','framesSHA256','traceSHA256']){
  check(a[k]);check(b[k]);assert.notEqual(a[k],b[k],'reused sample');
 }
 assert(Date.parse(a.end)<Date.parse(b.start),'overlapping sessions');
 assert.equal(a.request.balance,a.id);
 assert.deepEqual(b.request,{...a.request,balance:b.id},'run settings, seed or binary changed');
 const runs=[a,b].map(x=>{
  assert(Date.parse(x.start)<Date.parse(x.end),'invalid session');
  assert(x.metrics.id===x.id&&Number.isFinite(x.metrics.fps)&&Number.isFinite(x.metrics.low1Fps));
  const {prior,release}=x.proof;
  assert(Number.isSafeInteger(prior)&&prior>0&&release.counts.submit>0);
  for(const t of ['before','overlap']){
   const m=x.totals[t];
   assert(m.reports>0&&m.siteDrops===0&&m.ownerRejected===0&&m.refused===0,'unverified RT counters');
  }
  const {frames,totalUs,fps,meanMs,low1Fps,p99Ms,needMeanCutMs,missed,over50ms}=x.metrics;
  return {id:x.id,prior,submitted:release.counts.submit,frames,totalUs,fps,meanMs,low1Fps,p99Ms,
    needMeanCutMs,missed,over50ms,averageMet:fps>=30,lowMet:low1Fps>=25};
 });
 return {runs,checkedSelections:runs.reduce((n,r)=>n+r.prior,0),
  bothRatesBothRuns:runs.every(r=>r.averageMet&&r.lowMet),performanceComparison:null,
  scope:'Two startup traces, same request except run identifier. Scene and image parity not assumed.'};
}

export function closed(dir,lab,n){
 const id='lmb-pad-'+n;
 const raw=name=>readFileSync(join(dir,name)),record=name=>readFileSync(join(lab,name+'-'+n+'.json'));
 const outcome=JSON.parse(record('outcome')),reviewBytes=record('review'),review=JSON.parse(reviewBytes);
 const log=raw('play.log.err'),text=log.toString(),times=raw('frametimes.us'),input=raw('request.json'),req=JSON.parse(input);
 assert.equal(outcome.id,id);assert.equal(outcome.engine,req.sha256);
 assert.equal(outcome.source,req.verified.source);
 assert.equal(outcome.logSHA256,hash(log));assert.equal(outcome.inputSHA256,hash(input));
 assert.equal(outcome.reviewSHA256,hash(reviewBytes));
 assert.deepEqual(outcome.exit,JSON.parse(raw('exit.json')));
 assert(outcome.exit.code===0&&outcome.exit.signal===null);
 assert.deepEqual(outcome.controls.map(x=>x.action),['Player','Wake','PanRight','PanLeft','TiltUp','TiltDown','CameraMinute']);
 assert.match(outcome.minute.release,/^released seq=7 frame=\d+ interrupted=false$/);
 check(outcome.traceSHA256);
 assert.equal(outcome.engine,'786B3C61C04DD2E598BC44FA20675C0678CBF1511FE74D2E14E29CEA627B6984');
 assert.equal(outcome.source,'817a3d4ab3555ff1a2aa365dd0d57232874472b06e49b304dbaadbf76cdd2b0c');
 const metrics=budget(outcome,review,times);
 assert.deepEqual(metrics,outcome.budget);
 const rt=auditRt(text,times.toString());
 assert.equal(rt.warnings.length,0);
 assert.equal(rt.first,review.window.first);assert.equal(rt.last,review.window.last);
 const proof=confirm(text,rt.first);
 assert.equal(proof.prior,outcome.otherListSelections);assert.deepEqual(proof.release,outcome.release);
 return {id,request:req,start:review.window.startUtc,end:outcome.exit.at,proof,totals:rt.totals,metrics,
   logSHA256:hash(log),framesSHA256:hash(times),traceSHA256:review.window.traceHash};
}

if(import.meta.main){
 const [d1,l1,d2,l2,...rest]=process.argv.slice(2);
 assert(d1&&l1&&d2&&l2&&!rest.length,'expected run95 report95 run96 report96');
 console.log(JSON.stringify(repeated(closed(d1,l1,95),closed(d2,l2,96)),null,2));
}
