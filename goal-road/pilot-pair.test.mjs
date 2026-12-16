import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qualityEnv,qualityRequest} from './pilot-quality.mjs';
import {interval,stats,held,span,sensors} from './pilot-pair.mjs';

test('The opt-in TLAS comparison varies only the override, even with dirty ambient flags',()=>{
 const paths={data:'d',cache:'c',frames:'f',trace:'t'},parent={LARP_RT_FAST_TRACE:'all',LARP_RT:'off',lara:'safe'};
 const a=qualityEnv(paths,parent),b=qualityEnv(paths,parent,true);
 assert.equal(a.LARP_RT_FAST_TRACE,undefined);
 assert.deepEqual(b,{...a,LARP_RT_FAST_TRACE:'0'});
 assert.equal(b.LARP_RT,'hardware');
 assert.deepEqual(qualityRequest(true),{...qualityRequest(),rtBuildFlags:'title'});
 assert.throws(()=>qualityEnv(paths,parent,'all'));
});
const row={frames:3,through:5,elapsed_us:220001,max_us:150000,over100:1};
test('First delta ends at frame two and totals must match duration, maximum, spikes',()=>{
 const times=[17,40000,30000,150000,20];
 assert.deepEqual(interval(times,row),[40000,30000,150000]);
 for(const bad of [{max_us:149999},{elapsed_us:220003},{over100:0},{through:4},{through:7}]){
   assert.throws(()=>interval(times,{...row,...bad}));
 }
});
test('Fixed window starts after the 2s settle and requires all 30s',()=>{
 const us=Array(1700).fill(20000);
 assert.deepEqual(held(us,11),[112,1611]);
 assert.throws(()=>held(us.slice(0,1609),11));
 const s=stats(us,60);
 assert.equal(s.fps,50);assert.equal(s.shareInBudget,0);assert.equal(s.p99ms,20);
 const a={...row,through:501,frames:500,elapsed_us:10000000,max_us:20000,over100:0,rt:{tops:30,refused:0,updates:3},
    waitsUs:{present_us:200000,gpu_wait_us:50,pso_wait_us:10},utc:'2026-12-16T00:01:00.000Z',timed:true,cachedMemory:{budget:456,used:123}};
 const b={...a,through:1001,utc:'2026-12-16T00:01:10.000Z'};
 assert.equal(span([a,b],3,999,us,60).frames,997);
 for(const bad of [{through:1002},{rt:{tops:0,refused:0}},{rt:{tops:12,refused:3}},{timed:false},{cachedMemory:null}])
   assert.throws(()=>span([a,{...b,...bad}],3,999,us,60));
 assert.equal(sensors([],{startUtc:a.utc,endUtc:b.utc}).gpu3dMean,null);
});
