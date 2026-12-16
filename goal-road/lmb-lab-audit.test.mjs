import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {audit,memoryWindow,sensitivity} from './lmb-lab-audit.mjs';

const saved=JSON.parse(read(join(base,'reports/vram/lmb-lab/result.json')));
test('29, 32, 37 audit is bound to raw intervals, memory, trial receipts and archived scoring sources',()=>{
 const report=audit();
 assert.deepEqual(report,saved);
 const rows=report.trials;
 assert.deepEqual(rows.map(t=>[t.memory.first,t.memory.last,t.memory.count,t.memory.dedicatedBytes.median,t.memory.residentBytes.median]),
   [[86,145,60,11542052864,12343568384],[82,141,60,13531117568,12140566528],[92,151,60,11383668736,12389588992]]);
 assert.deepEqual(rows.map(t=>[t.frames,t.local.low1Count,t.labDisplay.low1Count,t.labDisplay.fps,t.labDisplay.low1Fps]),
   [[2116,22,21,35.3,33.1],[1573,16,15,26.2,24.7],[2131,22,21,35.5,32.9]]);
 for(const t of rows){
   assert.equal(t.local.bothRatesMet,false);
   assert.equal(t.officialScore,null);
   assert.equal(t.referenceFps,null);
   assert.equal(t.seriesXFidelity,null);
   assert.equal(t.generatedShare,null);
   assert.equal(t.render.driverAndExternalFgChecked,false);
   assert.equal(t.recognizedLabLogFormat,false);
 }
 assert.deepEqual(rows.map(t=>t.labRenderPresetMatches),[true,false,true]);
 assert.equal(rows[1].memorySensitivity,null);
 assert.equal(rows[2].memorySensitivity.GiB.conditionalCeiling,97.8);
 assert.equal(rows[2].memorySensitivity.decimalGB.conditionalCeiling,97.1);
});
test('100ns memory timestamps exclude edge-crossing readings even when JS milliseconds match',()=>{
 const time=s=>'2026-12-15T22:55:'+s+'Z';
 const w={startUtc:time('01.000'),endUtc:time('03.000')};
 const sample=(a,b,i)=>({beginUtc:time(a),endUtc:time(b),schema:2,package:'play-lmb-profile',gpuInstance:'one',
   birthUtc:time('00.000'),sample:i,dedicatedBytes:200*(i+1),residentBytes:300*(i+1),sharedBytes:0});
 const data=[sample('00.9999999','01.100',0),sample('01.200','01.201',1),sample('02.000','02.100',2),sample('02.999','03.0000001',3)];
 const m=memoryWindow(data,w);
 assert.deepEqual([m.count,m.first,m.last,m.residentBytes.median],[2,1,2,750]);
 for(const change of [{sample:0},{package:'other'},{gpuInstance:'other'},{birthUtc:time('00.003')},
    {dedicatedBytes:null},{residentBytes:0},{endUtc:time('00.001')},{beginUtc:time('01.010')}]){
   const trial=structuredClone(data);
   Object.assign(trial[1],change);
   assert.throws(()=>memoryWindow(trial,w));
 }
 assert.throws(()=>memoryWindow(data.slice(0,3),w));
});
test('unit sensitivity saturates at public anchors and never counts shared memory as dedicated',()=>{
 const mem=(v,r)=>({dedicatedBytes:{median:v*2**30},residentBytes:{median:r*2**30},sharedBytes:{median:10*2**30}});
 for(const [v,r,loss] of [[8,16,0],[10,16,1.68],[12,16,3.36],[16,16,5.88],[20,16,7.56],[24,16,8.4],[8,24,1.68],[8,32,3.36],[8,48,5.04],[8,64,5.6],[25,65,14]])
   assert.equal(sensitivity(mem(v,r),saved.criteria,2**30).conditionalMemoryLoss,loss);
 assert.throws(()=>sensitivity(mem(0,16),saved.criteria,2**30));
 assert.throws(()=>sensitivity(mem(8,16),saved.criteria,1024));
});
