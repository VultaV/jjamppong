import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {checkedReceipts,driveWitness,labelBounds,matchScatterRequests,scatterState,scatterTrial,scatterEvidence} from './lmb-scatter-review.mjs';
import {location} from './pilot-review.mjs';
import {groups} from './lmb-gpu-review.mjs';

const tag='layer: heap scatter upload';
const ready='2026-12-15T19:29:25.000564Z  INFO larp_gpu::host: heap scatter: compute shader ready (replaces batched CopyBufferRegion for fed heap)';
const fallback='2026-12-15T19:29:25.000564Z  WARN larp_gpu::host: heap scatter: unavailable, falling back to copy queue error=failed';
const ranking=n=>Array.from({length:n},(_,i)=>({name:'other '+i,ms:139-i}));
test('a missing layer in a top-40 list has an upper bound, not a zero duration',()=>{
  const b=labelBounds([{frames:180,ranked:ranking(40)}]);
  assert.equal(b.printedMsPerFrame,null);
  assert.equal(b.upperMsPerFrame,0.1005);
  assert.equal(b.lowerMsPerFrame,0);
  assert.equal(labelBounds([{frames:180,ranked:ranking(39)}]).upperMsPerFrame,0);
});
test('rank bounds include unlisted reports with full frame weights and outward rounding',()=>{
  const b=labelBounds([{frames:180,ranked:ranking(40)},{frames:60,ranked:[{name:tag,ms:120}]}]);
  assert.equal(b.printedMsPerFrame,0.03);
  assert.equal(b.lowerMsPerFrame,0.029875);
  assert.equal(b.upperMsPerFrame,0.1055);
  assert.equal(b.listedFrames,60);
  assert.equal(b.listed,1);
  assert.equal(b.full,1);
  assert.equal(scatterState([ready],b,true).evidence,'timed-layer');
  assert.throws(()=>scatterState([fallback],b,true));
});
test('a gap after a scatter marker is evidence of participation without providing its duration',()=>{
  const name='between lists: a list the queue had and not begun, after '+tag;
  const b=labelBounds([{frames:180,ranked:[{name,ms:100}]}]);
  assert.equal(b.listed,0);
  assert.equal(b.followingGap,1);
  assert.equal(scatterState([ready],b,true).evidence,'after-layer-marker');
});
test('an initialization message alone never establishes dispatch',()=>{
  const none={listed:0,followingGap:0};
  assert.equal(scatterState([ready],none,true).evidence,'initialized-only');
  assert.equal(scatterState([fallback],none,true).evidence,'fallback');
  assert.equal(scatterState([],none,true).evidence,'not-observed');
  assert.throws(()=>scatterState([ready],none,false));
  assert.throws(()=>scatterState([ready,fallback],none,true));
  assert.throws(()=>scatterState([ready,'heap scatter could not be followed by a signal'],none,true));
});
test('reject malformed rankings and duplicate labels',()=>{
  const row=ranked=>labelBounds([{frames:1,ranked}]);
  assert.throws(()=>row(ranking(41)));
  assert.throws(()=>row(ranking(2).reverse()));
  assert.throws(()=>row([{name:tag,ms:31},{name:tag,ms:29}]));
});
test('pin trial 21 and reject unrelated runtime, input and graphics changes',()=>{
  const control=JSON.parse(read(join(base,'reports/vram/lmb-pilot/input-pad-21.json')));
  const trial={...control,balance:'lmb-pad-28',heapScatter:true};
  matchScatterRequests(control,trial);
  for(const change of [{heapScatter:false},{balance:'lmb-pad-27'},{fg:true},{fullDigest:'changed'},{extra:true}])
    assert.throws(()=>matchScatterRequests(control,{...trial,...change}));
  assert.throws(()=>matchScatterRequests({...control,heapScatter:false},trial));
});
const receipt=(name,n=28)=>read(join(base,'reports/vram/lmb-pilot',name+'-pad-'+n+'.json'));
test('same-drive control uses only the changed arm, no scatter or other override',()=>{
  const control={...JSON.parse(receipt('input',21)),balance:'lmb-pad-29'};
  const trial=JSON.parse(receipt('input'));
  matchScatterRequests(control,trial,29);
  assert.throws(()=>matchScatterRequests(control,trial));
  for(const change of [{heapScatter:true},{balance:'lmb-pad-21'},{fogHeap:false},{extra:true}])
    assert.throws(()=>matchScatterRequests({...control,...change},trial,29));
});
test('both cache inventory and seed contents match after checking the mode field',()=>{
  const req=JSON.parse(receipt('input')),control={...JSON.parse(receipt('input',21)),balance:'lmb-pad-29'};
  const seed=receipt('seed'),warm=receipt('warm'),prior=receipt('warm',3);
  const expected=checkedReceipts(req,seed,warm,prior);
  const w={...JSON.parse(warm),mode:control.balance};
  assert.deepEqual(checkedReceipts(control,seed,JSON.stringify(w),prior),expected);
  assert.throws(()=>checkedReceipts(control,seed,warm,prior));
  assert.throws(()=>checkedReceipts(control,seed,JSON.stringify({...w,sha256:'changed'}),prior));
  assert.throws(()=>checkedReceipts(control,seed,JSON.stringify(w),Buffer.alloc(8)));
  assert.throws(()=>checkedReceipts(control,'{}',JSON.stringify(w),prior));
});
test('bind DirectStorage initialization to the exact arm, drive and time',()=>{
  const log='2026-12-15T20:49:35.248607Z  INFO larp_hle::modules::dstorage::store: dstorage store: new (another decoder, format or none before) dir=D:\\Jjamppong-QA\\lmb-pad-29\\cache\\dstorage emptied_mb=0';
  const id='lmb-pad-29',start='2026-12-15T20:51:06.356Z';
  assert.equal(driveWitness(log,id,start).path,'D:\\Jjamppong-QA\\lmb-pad-29\\cache');
  for(const bad of ['',log+'\n'+log,log.replace('29\\','28\\'),log.replace('D:','C:'),log.replace('mb=0','mb=1')])
    assert.throws(()=>driveWitness(bad,id,start));
  assert.throws(()=>driveWitness(log,id,'2026-12-15T20:49:34Z'));
});
if(process.env.JJAM_LMB_SCATTER_AUDIT==='1'){
  test('drive proof augments the pinned 28 result without changing previous metrics',async()=>{
    const {cache,...result}=await scatterTrial(28,true);
    assert.equal(cache.store,'D:\\Jjamppong-QA\\lmb-pad-28\\cache\\dstorage');
    assert.equal(cache.memorySHA256,'158843131102ac4afd4968ab8d0b3b6f6457693f65e18a034eab7ea804d62d7b');
    assert.deepEqual(result,JSON.parse(read(join(base,'reports/vram/lmb-profile/scatter-28.json'))).trial);
  });
  test('an in-memory fixture with a listed upload keeps the original graphics waits and excludes partial spans',()=>{
    const {run}=location('lmb-pad-21');
    const source=read(join(run,'play.log.err')).toString();
    const {window}=JSON.parse(read(join(base,'reports/vram/lmb-profile/gpu-21.json')));
    const fixture=ready+'\n'+source.replaceAll('layer: depth textures and their twins',tag);
    const s=scatterEvidence(fixture,{window,...groups(fixture,window)},true);
    assert.equal(s.status.evidence,'timed-layer');
    assert.equal(s.bounds.listed,11);
    assert.equal(s.bounds.listedFrames,1980);
    assert.equal(s.bounds.printedMsPerFrame,0.364727);
    assert.equal(s.bounds.lowerMsPerFrame,0.364227);
    assert.equal(s.bounds.upperMsPerFrame,0.365228);
    assert.equal(s.gaps.copyMs,1.193818);
  });
  test('replay actual 21 timing and wait companions from the original closed log',async()=>{
    const r=await scatterTrial(21);
    assert.equal(r.status.evidence,'not-requested');
    assert.equal(r.timing.reports,11);
    assert.equal(r.timing.frames,1980);
    assert.equal(r.bounds.listed,0);
    assert.equal(r.wholeRunMarkers.either,0);
    assert.equal(r.bounds.upperMsPerFrame,0.157591);
    assert.equal(r.heapFeed.reports,58);
    assert.equal(r.gaps.copyMs,1.193818);
    assert.equal(r.gaps.lateMs,0.936909);
    assert.equal(r.gaps.earlierMs,0.256909);
    assert.equal(r.gaps.allSubmittedMs,1.315273);
  });
}
