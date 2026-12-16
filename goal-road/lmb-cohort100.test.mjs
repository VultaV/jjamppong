import test from 'node:test';
import assert from 'node:assert/strict';
import {directPlan,placement,poolBound} from './lmb-placement100.mjs';
import {cameraEvents,contrast,inside,pairedMemory,replay,sliceWindow} from './lmb-cohort100.mjs';

const budget=10*2**30,edge=budget/10*8;
const near={budget,used:edge,placed:0},high={budget,used:edge+1};
const slot=(props={})=>({id:'A',generation:1,born:1,bytes:65536,uploaded:true,
  covered:true,inClass:true,direct:false,asks:[],...props});
const plan=(s,m=high)=>directPlan(m,101,[slot(s)]);
const stamp=n=>new Date(n).toISOString();

test('budget divides before multiplying and the placement edge is inclusive',()=>{
  assert.equal(placement({...near,budget:budget+9}).ceiling,edge);
  assert.equal(placement(near).short,false);
  assert.equal(placement({...near,placed:1}).short,true);
  assert.equal(placement({...near,request:1}).short,true);
  assert.equal(placement({budget,used:budget}).overBudget,false);
  assert.equal(placement({budget,used:budget+1}).overBudget,true);
});
test('no headroom verdict from missing placement counter or small card',()=>{
  assert.equal(placement({budget,used:edge}).short,null);
  assert.equal(placement(high).short,true);
  assert.deepEqual(placement({budget:10,used:11}),{headroom:-1,overBudget:true,ceiling:null,short:null});
  assert.throws(()=>placement({...near,used:-1}));
  assert.throws(()=>placement({...near,budget:0}));
});
test('direct pass asks for zero bytes, unlike a new placement',()=>{
  assert.equal(plan({}, {...near,request:2**20}).directCount,0);
});
test('age starts at birth, regardless of request history',()=>{
  assert.equal(plan({born:38}).directCount,0);
  assert.equal(plan({born:37}).directCount,1);
  assert.equal(plan({asks:[37]}).directCount,1);
  assert.equal(plan({asks:[38]}).directCount,0);
  assert.equal(plan({bytes:65535}).directCount,0);
});
test('four distinct request frames make a hot object, even with unknown pressure',()=>{
  const hot=asks=>({direct:true,asks});
  assert.equal(plan(hot([37,38,99,99,101])).localCount,0);
  assert.equal(plan(hot([38,39,99,101]),{budget,used:0}).localCount,1);
  assert.equal(plan(hot([]),near).localCount,1);
  assert.equal(plan(hot([]),{budget,used:0}).unknown,1);
});
test('no candidate from partial history or objects outside the class',()=>{
  for(const props of [{covered:false},{inClass:false},{uploaded:false},{direct:undefined}]){
    assert.equal(plan(props).directCount,0);
  }
  assert.equal(plan({covered:false}).unknown,1);
  assert.equal(plan({}).changesApplied,0);
  assert.equal(plan({}).eligibilityVerified,false);
});
test('foreign generations, duplicates and invalid frames fail closed',()=>{
  for(const props of [{asks:[0]},{asks:[102]},{born:102},{generation:NaN},{bytes:0}]){
    assert.throws(()=>plan(props));
  }
  assert.throws(()=>directPlan(high,101,[slot(),slot({generation:2})]),/ambiguous/);
});
test('largest 64, tie and order ambiguity handled separately',()=>{
  const many=Array.from({length:65},(_,i)=>slot({bytes:65536+i,id:String(i)}));
  const p=directPlan(high,101,many);
  assert.equal(p.directCount,64);
  assert.equal(p.considerDirect.at(-1).bytes,65537);
  many[0].bytes++;
  const tie=directPlan(high,101,many);
  assert.equal(tie.candidateBytes,p.candidateBytes);
  assert.equal(tie.considerDirect,null);
  const local=directPlan(near,101,many.map(s=>({...s,direct:true})));
  assert.equal(local.localCount,64);
  assert.equal(local.considerLocal,null);
});
test('conservative rounding of the whole-pool thought experiment',()=>{
  const bound=cardMiB=>poolBound({cardMiB,budgetMiB:10000,copiesMiB:1000.5});
  assert.equal(bound(9002).stillShort,true);
  assert.equal(bound(9001).stillShort,null);
  assert.equal(bound(8999).stillShort,false);
  assert.throws(()=>poolBound({cardMiB:0,budgetMiB:0,copiesMiB:0}));
});
test('frame 2 is the first delta and slow thresholds are strict',()=>{
  const dt=[50000,50001,100000,100001,9];
  const r={frames:4,through:5,elapsed_us:300005,max_us:100001,over100:1};
  const w=sliceWindow(dt,r);
  assert.equal(w.over50,3);
  assert.equal(w.p99Ms,100.001);
  assert.throws(()=>sliceWindow(dt,{...r,through:4}));
  assert.throws(()=>sliceWindow(dt,{...r,elapsed_us:300006}));
  assert.throws(()=>sliceWindow(dt,{...r,over100:2}));
});
test('p99 is a quantile, low FPS uses the mean of the slowest percent',()=>{
  const d=[90000,70000,...Array(198).fill(30000)];
  const w=sliceWindow(d,{frames:200,through:201,elapsed_us:6100000,max_us:90000,over100:0});
  assert.equal(w.low1Fps,12.5);
  assert.equal(w.p99Ms,30);
});
test('match both memory counters, observation time and values',()=>{
  const row={through:300,utc:stamp(10000),cachedMemory:{budget,used:edge,budget_frame:300}};
  const m={utc:stamp(9999),through:300,system:budget,used:edge,invalid:0};
  assert.equal(pairedMemory(row,[m]).short,null);
  for(const samples of [[],[m,m],[{...m,through:301}],[{...m,utc:stamp(9989)}],
    [{...m,used:edge-1}],[{...m,system:budget-1}],[{...m,invalid:1}]]){
    assert.throws(()=>pairedMemory(row,samples));
  }
  assert.throws(()=>pairedMemory({...row,cachedMemory:{...row.cachedMemory,budget_frame:299}},[m]));
});
test('GPU coverage uses only contained reports, weights by frames and preserves missing data',()=>{
  const row={utc:stamp(11000),elapsed_us:10000000};
  const g=(a,b,frames,graphics)=>({start:stamp(a),end:stamp(b),frames,msPerFrame:{graphics}});
  const a=g(1000,5000,100,10),b=g(5000,11000,300,30),c=g(0,2000,1,999);
  const r=inside({rows:[c,a,b]},row);
  assert.equal(r.graphics,25);
  assert.equal(r.copyWait,null);
  assert.equal(r.coveragePct,100);
  assert.equal(inside({rows:[a]},row).coveragePct,40);
  assert.equal(inside({rows:[c]},row),null);
  assert.equal(inside(null,row),null);
  assert.throws(()=>inside({rows:[a,a]},row));
});
test('camera log is checked even without GPU counters',()=>{
  const events=['armed','begin','right','right_end','left','left_end','done']
    .map((name,i)=>({name,frame:10*i,ms:100*i,utc:100*i}));
  const log=events.map(e=>stamp(e.utc)+' INFO larp_hle::modules::gameinput::bench: Jjamppong camera minute v1 event="'+e.name+'" frame='+e.frame+' elapsed_ms='+e.ms).join('\n');
  const window={first:11,last:59,startUtc:stamp(100),endUtc:stamp(600),totalUs:500000};
  cameraEvents(log,window,events);
  assert.throws(()=>cameraEvents(log.replace('right','left'),window,events));
  assert.throws(()=>cameraEvents(log,{...window,first:12},events));
});
test('contrasts exclude motion, ties and missing wait data',()=>{
  const point=(p99Ms,pose,copyWait)=>({p99Ms,pose,memory:{usagePct:94},
    host:{presentMs:30,fenceMs:0,psoMs:0},gpu:copyWait===null?null:{copyWait}});
  const a=point(34,'start',1),b=point(40,'moving',4),c=point(35,'turned',null);
  const runs=[{id:'x',intervals:[c,b,a]},{id:'y',intervals:[a,a]}];
  assert.deepEqual(contrast(runs).out.copyWait,{n:1,positive:1,meanDelta:3});
  assert.deepEqual(contrast(runs,true).out.copyWait,{n:0,positive:0,meanDelta:null});
  assert.equal(contrast(runs,true).out.p99Ms.meanDelta,1);
});
test('incomplete cohort or wrong source digest is rejected',()=>{
  assert.throws(()=>replay([]));
  assert.throws(()=>replay([{review:'{}',metrics:{}},{}]),/input digest mismatch/);
});
