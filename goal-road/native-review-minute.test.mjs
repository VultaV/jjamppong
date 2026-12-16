// Offline fixtures. Trial 6 supplies native route examples only. It never
// completed the later camera-minute protocol.
import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {location,nativeInputs} from './pilot-review.mjs';
import {nativeMinuteProof,reviewMinute} from './pilot-minute-review.mjs';
import {stats} from './pilot-pair.mjs';
import {base,read} from './vram-package.mjs';

const {req,folder,run}=location('lmb-pad-6');
const receipt=name=>JSON.parse(read(join(folder,name+'.json')));
const log=read(join(run,'play.log.err')).toString();
const range={first:2400,last:3810};

test('native inputs bind the save and warm inventory to trial 17',()=>{
 const seed=receipt('seed-pad-6'),warm=receipt('warm-pad-6');
 const baseline=receipt('input-pad-17'),reference=receipt('warm-pad-17');
 const check=(job,s,w)=>nativeInputs(job,s,w,baseline,reference);
 check(req,seed,warm);
 for(const key of ['fullDigest','snapshotSha256','inputSha256','titleConfig','test','slots'])
   assert.throws(()=>check({...req,[key]:null},seed,warm));
 assert.throws(()=>check(req,{...seed,digest:'wrong'},warm));
 assert.throws(()=>check(req,seed,{...warm,sha256:'wrong'}));
 assert.throws(()=>check(req,seed,{...warm,mode:'lmb-pad-17'}));
});

test('the native evidence gate keeps full views and identifies clipped scissor examples',()=>{
 const proof=nativeMinuteProof(req,log,range);
 assert.equal(proof.requestedCap,30);
 assert.equal(proof.capWrites,0);
 assert.equal(proof.rtTier,'1.1');
 assert.equal(proof.samplesByFrameThird.length,3);
 assert(proof.samplesByFrameThird.every(t=>t.mrtCounters>=1&&t.matchedMrt>=1));
 assert(proof.samplesByFrameThird.some(t=>t.clipped>0));
 for(const bad of [{cap:60},{requiredPages:25560},{guardProfile:false},{scale:2/3},{fg:true},{rt:'off'},
   {memory:{...req.memory,LARP_FRAME_RATE:'60'}},{memory:{...req.memory,LARP_UPSCALER_SCALE:'1'}}])
   assert.throws(()=>nativeMinuteProof({...req,...bad},log,range));
});

test('native evidence rejects startup, routing, submission and in-window conflicts',()=>{
 const altered=(from,to)=>{
   const bad=log.replace(from,to);
   assert(bad!==log,'missing fixture marker');
   assert.throws(()=>nativeMinuteProof(req,bad,range));
 };
 altered('pages=32768 references=4','pages=25560 references=4');
 altered('native guard: capacities verified before title start','');
 altered('host ray tracing: on','host ray tracing: off');
 altered('layer_wanted=false','layer_wanted=true');
 altered('picked=6 answered=6','picked=7 answered=6');
 altered('generated_each=0','generated_each=1');
 altered('xefg_requested=false','xefg_requested=true');
 altered(/present_counter=2440 .*?color_w=3840/,'present_counter=2440 kind="indirect" mrt=6 color_w=2560');
 altered(/^.*MRT candidate present_counter=2[4-8]\d\d .*$/gm,'');
 for(const marker of ['Jjamppong FSR dispatch','made 60 (LARP_FRAME_RATE)','larp_gpu::host::sendprep: mode="1"'])
   assert.throws(()=>nativeMinuteProof(req,log+marker+'\n',range));
});

test('a displayed 30.000 fps is not proof of reaching 30 or the 25 fps low floor',()=>{
 const fast=Array(1800).fill(33333),miss=[...fast];
 miss[0]+=601;
 assert(stats(fast,30).bothRatesMet);
 assert.equal(stats(miss,30).fps,30);
 assert.equal(stats(miss,30).averageMeetsTarget,false);
 const spikes=Array(1800).fill(33000);
 spikes.fill(40001,0,18);
 const result=stats(spikes,30);
 assert(result.averageMeetsTarget&&!result.low1MeetsTarget&&!result.bothRatesMet);
 assert.equal(result.minLow1Fps,25);
});

for(const [n,mode] of [[17,'anchor'],[18,'copy']]){
 test('trial '+n+' still reproduces the archived FSR review exactly',async()=>{
   const expected=JSON.parse(read(join(base,'reports/vram/lmb-'+mode,'review-'+n+'.json')));
   assert.deepEqual(await reviewMinute('lmb-pad-'+n),expected);
 });
}
