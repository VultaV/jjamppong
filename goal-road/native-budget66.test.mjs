import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {budget,compare} from './native-budget66.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
function fixture(id='a',dt=Array(1500).fill(40000)){
 const trace=dt.join('\n')+'\n',bytes=Buffer.from('5\n'+trace+'17\n');
 const trial={id,logSHA256:hash(id),framesSHA256:hash(bytes),engine:hash('engine'),
   wake:{refused:[]},preWake:[{loMs:23600,hiMs:23601},{loMs:24400,hiMs:24403}]};
 const totalUs=dt.reduce((s,n)=>s+n,0),low1Count=Math.ceil(dt.length/100);
 const low1Us=dt.toSorted((a,b)=>b-a).slice(0,low1Count).reduce((s,n)=>s+n,0);
 const review={id,exe:trial.engine,logHash:trial.logSHA256,dispatches:0,
   native:{extent:'3840x2160',rtTier:'1.1',requestedCap:30,fg:'no_request_or_route_in_samples',
     samplesByFrameThird:Array.from({length:3},()=>({presentSamples:8,matchedMrt:32,clipped:0}))},
   window:{first:3,last:2+dt.length,frames:dt.length,targetFps:30,minLow1Fps:25,traceHash:hash(trace),
     totalUs,low1Count,low1Us,low1Fps:low1Count*1e6/low1Us,fps:dt.length*1e6/totalUs}};
 return [trial,review,bytes];
}
function pair(){
 const [a,...first]=fixture(),[b,...second]=fixture('b',Array(1800).fill(33334));
 return [{schema:1,trials:[a,b],comparison:{sameSlotVersions:true,sameInputDigest:true,
   sameFullDigest:true,preWakeStatus:'candidate_only'},still:{status:'candidate_only',
   lightCandidate:true,geometryCandidate:true,failures:[]}},[first,second]];
}
test('exact low floor, all 1s spans, and leading/trailing intervals excluded',()=>{
 const v=budget(...fixture());
 assert.equal(v.low1Met,true);assert.equal(v.low1MarginMs,0);assert.equal(v.averageMet,false);
 assert.equal(v.longestMiss,1500);assert.equal(v.firstWorst,3);
 assert.equal(v.rolling.samples,1476);
 assert.deepEqual(v.rolling.slowest,{first:3,last:27,us:1e6,fps:25});
});
test('integer rate comparisons around 30 and ceil of slowest 1%',()=>{
 const v=budget(...fixture('x',Array.from({length:600},()=>[33333,33333,33334]).flat()));
 assert(v.averageMet&&v.low1Met);assert.equal(v.missed,600);assert.equal(v.longestMiss,1);
 const x=budget(...fixture('y',[...Array(1800).fill(33333),51000]));
 assert.equal(x.over50ms,1);assert.equal(x.lowCount,19);assert.equal(x.averageMet,false);
});
test('reject modified trace, wrong window and incomplete minute',()=>{
 for(const f of [(t,r,b)=>b[0]++, (t,r)=>r.window.first++, (t,r)=>r.window.low1Us++,
   (t,r)=>r.window.traceHash=hash('x'),(t,r)=>r.logHash=hash('other')]){
   const x=fixture(); f(...x);assert.throws(()=>budget(...x));
 }
 for(const n of [1499,1501])assert.throws(()=>budget(...fixture('a',Array(n).fill(40000))));
});
test('refuse generated frames, scaler dispatches, off-size or clipped samples',()=>{
 for(const f of [r=>r.native.fg='on',r=>r.dispatches=1,r=>r.native.extent='2560x1440',
   r=>r.native.rtTier=null,r=>r.native.samplesByFrameThird[1].clipped=1]){
   const x=fixture(); f(x[1]);assert.throws(()=>budget(...x));
 }
});
test('simulated wake cannot replace actual shots or clear prior failure',()=>{
 const [p,inputs]=pair(),b=p.trials[1];
 b.wake.refused.push({});b.slotReplay={final:'due'};b.preWake[0].hiMs=23726;
 b.preWake[1]={loMs:24451,hiMs:24452};p.still.failures.push('drift');
 p.comparison.sameFullDigest=false;p.comparison.preWakeStatus='rejected';
 assert.deepEqual(compare(p,inputs).exclusions,['seed','retry_or_missing','capture_1','drift_2','pre_wake','pre_minute']);
});
test('even clean stills do not prove scene equivalence or performance wins',()=>{
 const [p,inputs]=pair(),v=compare(p,inputs);
 assert.deepEqual(v.exclusions,[]);assert.equal(v.performanceVerdict,null);assert.equal(v.matchedScene,false);
 assert.throws(()=>compare(p,inputs.toReversed()));
});
