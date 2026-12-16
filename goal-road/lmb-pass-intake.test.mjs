import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {checkWave,makeTrial,runTrial,slot} from './lmb-wave8.mjs';
const lab=join(base,'reports/vram/lmb-compare/passes-29-32');
const report=file=>JSON.parse(read(join(lab,file+'.json')));

test('LMB measured cost is only for direct same-stage sources present in all windows',()=>{
 const {zipEntries,changed,all,measured,lmb051,lmb052,candidates,count,groupMs}=report('intake');
 assert.deepEqual(zipEntries,[275,275]);assert.deepEqual(changed,[]);
 assert.deepEqual([all.length,measured,lmb051,lmb052,candidates.length,count],[153,153,33,33,7,7]);
 assert.deepEqual(candidates.map(x=>x.key).sort(),all.filter(x=>x.v052&&!x.source).map(x=>x.key).sort());
 for(const profile of ['quality','native']){
   assert.equal(+candidates.reduce((acc,p)=>acc+p[profile],0).toFixed(6),groupMs[profile]);
 }
 const {results}=report('pairs');
 assert.deepEqual(results.map(x=>x.key).sort(),all.filter(x=>x.v052&&x.source).map(x=>x.key).sort());
 assert.deepEqual(['localMatchesCone','sameBinary','sameAbi','sameCalls','sameBody'].map(k=>results.filter(x=>x[k]).length),[24,4,20,8,4]);
});
test('shadow reduction slots, XOR coverage and uint wrap',()=>{
 assert.deepEqual(checkWave(),{lanes:32,slots:4,vectors:1024,checks:98304});
 for(const bad of [-1,1.5,32,NaN])assert.throws(()=>slot(bad));
});
test('only enter wave8 with a full wave, preserving LDS, late broadcast and local include',()=>{
 const inputs=['local','upstream'].map(d=>read(join(lab,d,'96ccb14ef981fd85.compute.hlsl')));
 for(const i of [0,1]){
   const copy=inputs.slice();copy[i]=copy[i].subarray(1);assert.throws(()=>makeTrial(...copy));
 }
 const text=makeTrial(...inputs);
 assert.equal(text,read(join(lab,'wave8/shadow.hlsl')).toString());
 assert.match(text,/\[WaveSize\(32\)\]/);
 assert.match(text,/\[branch\] if \(WaveActiveCountBits\(true\) == 32u\)\s*\{\s*_22285 = wave_min8/);
 assert.match(text,/else\s*\{\s*uint _22263 = /);
 const atomics=s=>s.match(/Interlocked(?:Min|Max|Add)\(.*;/g);
 assert.deepEqual(atomics(text),atomics(inputs[0].toString()));
 assert.equal(atomics(text).filter(line=>line.includes('(_92[')).length,6);
 assert.equal(text.split('        float _22322 = ')[1],inputs[0].toString().replaceAll('\r\n','\n').split('        float _22322 = ')[1]);
 assert.deepEqual(read(join(lab,'wave8/trace_shadow_rays.hlsli')),read(join(lab,'local/trace_shadow_rays.hlsli')));
});
test('replay source archive, paired DXC binaries and isolated shadow candidate',()=>{
 const r=runTrial(false);
 assert.equal(r.extraLaneReads,18);
 assert.notEqual(r.candidate.sha,r.local);assert.notEqual(r.candidate.sha,r.upstream);
});

