import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {restore} from './materialize.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const accepted = [53, 55, 57, 63, 66, 67, 75, 78, 80, 84, 87, 89, 94, 95, 96, 97, 99, 100, 101, 102, 103, 104, 105];
const expected = [...Array.from({length: 50}, (_, i) => i + 1), ...accepted]
  .map(id => String(id).padStart(2, '0'));
const trials = fs.readdirSync(path.join(root, 'trials')).sort((a,b) => Number(a)-Number(b));
assert.deepEqual(trials, expected, 'Missing or unlisted trial');
let measured = 0;
for (const n of trials) {
  const base = 'trials/' + n + '/';
  const r = JSON.parse(read(base + 'result.json'));
  assert.equal(r.trial, Number(n));
  if (accepted.includes(r.trial)) {
    assert(['hardware-only', 'measured', 'tooling', 'pipeline-checked'].includes(r.status));
    const previous = trials[trials.indexOf(n) - 1];
    assert.equal(r.parentSourceSha256, JSON.parse(read('trials/' + previous + '/result.json')).sourceSha256);
    if (r.trial === 87) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":16,"failed":0,"hardwareRuns":2,"workloads":6,"pairs":576,"performanceVerdict":null});
      for (const file of ['goal-road/lmb-timing87.mjs', 'goal-road/lmb-timing87.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 89) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":32,"failed":0,"hardwareRuns":1,"intervals":11,"frames":1435,"aCount":717,"bCount":718,"performanceVerdict":null});
      for (const file of ['goal-road/lmb-ab89.mjs', 'goal-road/lmb-ab89.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 94) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":7,"failed":0,"hardwareRuns":0,"shaders":2,"paths":4,"performanceVerdict":null});
      for (const file of ['goal-road/lmb-cfg94.mjs', 'goal-road/lmb-cfg94.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 95) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":12,"failed":0,"hardwareRuns":1,"trackedLists":62,"selected":348,"missing":0,"unsubmitted":0,"performanceVerdict":null});
      for (const file of ["goal-road/lmb-confirm95.mjs","goal-road/lmb-confirm95.test.mjs","goal-road/lmb-defer95-source.mjs","goal-road/lmb-defer95.mjs","goal-road/lmb-defer95.test.mjs","goal-road/lmb-order85.mjs","goal-road/lmb-order85.test.mjs","goal-road/lmb-sent93.mjs","goal-road/lmb-sent93.test.mjs"]) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 96) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":6,"failed":0,"hardwareRuns":2,"checkedSelections":724,"frames":3386,"averageMet":false,"lowMet":true,"performanceVerdict":null});
      for (const file of ['goal-road/lmb-repeat96.mjs', 'goal-road/lmb-repeat96.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 97) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":15,"failed":0,"hardwareRuns":1,"shaders":2,"intervals":11,"frames":1539,"autoAdopt":false,"performanceVerdict":null});
      for (const file of ['goal-road/lmb-ab97.mjs', 'goal-road/lmb-ab97.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 99) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":12,"gpuCounterSelfTest":true,"failed":0,"archivedRuns":7,"recurringGroups":122,"plans":4,"intervals":76,"frames":9990,"autoAdopt":false,"performanceVerdict":null});
      for (const file of ["goal-road/lmb-paging68.test.mjs","goal-road/lmb-screen99.mjs","goal-road/lmb-screen99.test.mjs","trials/99/plan.json","goal-road/lmb-log-evidence.mjs"]) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 100) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {syntheticPassed:16,failed:0,archivedRuns:9,newRuns:0,
        identicalCli:true,negativeReplayChecks:4,autoAdopt:false,performanceVerdict:null});
      const {summary:s,records,contrast,excludingInput,afterLastInput}=r.archived;
      assert.equal(records.length,r.checks.archivedRuns);
      assert.deepEqual(records.map(x=>x.trial),[69,71,74,78,81,89,95,96,97]);
      assert.equal(s.runs,records.length);
      assert.equal(s.minuteFrames,records.reduce((n,x)=>n+x.frames,0));
      assert.equal(s.over50,records.reduce((n,x)=>n+x.over50,0));
      assert.equal(s.gpuFrames,records.reduce((n,x)=>n+(x.gpu?.frames??0),0));
      assert.deepEqual([s.minuteFrames,s.over50,s.intervals,s.fixedBudgetShort,s.overBudget,
        s.pairedGpuIntervals,s.nestedGpuFrames,s.poolSnapshots,s.shortEvenWithoutCopies],
        [14257,0,44,44,0,35,4595,18,16]);
      assert.deepEqual([contrast,excludingInput,afterLastInput].map(x=>[x.copyWait.positive,x.copyWait.n]),
        [[2,7],[4,7],[4,4]]);
      assert.equal(r.archived.sameSceneProven,false);
      assert.equal(r.archived.actualMoves,null);
      assert.equal(r.reference.publisherAuthenticated,false);
      assert.match(r.reference.zipSha256,/^[0-9a-f]{64}$/);
      assert(read(base+'README.md').includes(r.reference.zipSha256));
      for (const file of ['goal-road/lmb-cohort100.mjs','goal-road/lmb-cohort100.test.mjs','goal-road/lmb-placement100.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'),r.sha256[file]);
      }
    }
    if (r.trial === 101) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {syntheticPassed:4,failed:0,archivedRuns:7,usableNewRuns:0,
        autoAdopt:false,performanceVerdict:null});
      const {trials:ids,count,unknown,groups,bindingAliasVerified,speedup}=r.archived;
      assert.deepEqual(ids, [69,71,74,78,81,89,97]);
      assert.deepEqual([count,unknown,bindingAliasVerified,speedup],[98,0,false,null]);
      const {barrier,flagged,storeOnly,mixed,atomic}=groups;
      assert.deepEqual([barrier,flagged,storeOnly,mixed,atomic].map(g=>g.count),[12,3,1,1,1]);
      for (const {ms,min,max} of Object.values(groups)) {
        assert.equal(ms.length, r.checks.archivedRuns);
        assert(ms.every(x=>Number.isFinite(x)&&x>0));
        assert.deepEqual([min,max],[Math.min(...ms),Math.max(...ms)]);
      }
      for (const i of ids.keys()) {
        const ns=g=>Math.round(g.ms[i]*1e6);
        assert.equal(ns(flagged),ns(storeOnly)+ns(mixed)+ns(atomic));
        assert(ns(flagged)<=ns(barrier));
      }
      assert.equal(createHash('sha256').update(JSON.stringify(r.archived)).digest('hex'),
        '27c5841c959e185aee0e0bc28f942980deba7b00db0d3e7ae3fed9872a274d0b');
      for (const file of ['goal-road/lmb-uav101.mjs','goal-road/lmb-uav101.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'),r.sha256[file]);
      }
    }
    if (r.trial === 102) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {syntheticPassed:7,failed:0,releasedSteps:6,verifiedMotions:4,
        usableNewRuns:0,autoAdopt:false,performanceVerdict:null});
      assert.deepEqual(r.minute,{seq:7,reason:'unfocused',started:false,exitCode:0});
      assert.deepEqual(r.controller,{
        inputSha256:'e436e9e4bfb430b6dbfe976e450dc3947eeb1039b20b8248eda59a6061401a41',
        outputSha256:'205f5d1ffd6d2a30856a5c02b524e66311735210faff7ed7c47f64619441bc96',
        matchedArchivedOutput:true});
      assert.deepEqual(r.windows.map(w=>[w.arm,w.firstWakeMs,w.gameplayMs,w.commandMs,w.floorMs]),
        [['pad-101',17447,22850,null,22000],['pad-102',18384,null,21558,17000]]);
      for (const w of r.windows) {
        assert.equal(w.expiresMs,w.firstWakeMs+4600);
        assert.equal(w.startMs,Math.max(w.firstWakeMs,w.floorMs));
        assert.equal(w.earliestMs,w.startMs+950);
        const inside=t=>t>=w.earliestMs&&t<=w.expiresMs&&(w.gameplayMs===null||t<w.gameplayMs);
        assert.equal(w.fitsFirstReport,inside(w.earliestMs));
        assert.equal(w.observedWithinWindow,w.commandMs===null?null:inside(w.commandMs));
      }
      const {actions,registration}=r.camera;
      assert.deepEqual(actions,['player','wake','pan-right','pan-left','tilt-up','tilt-down']);
      assert.deepEqual(registration.map(m=>m.op),actions.slice(2));
      assert.deepEqual(registration.map(m=>[m.axis,m.median4kPx,m.direction,m.good]),
        [['x',-224,'left',true],['x',224,'right',true],['y',12,'down',true],['y',-12,'up',true]]);
      for (const file of ['goal-road/lmb-wake102.mjs','goal-road/lmb-wake102.test.mjs','goal-road/lmb-arm102-source.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'),r.sha256[file]);
      }
    }
    if (r.trial === 103) {
      assert.equal(r.status,'tooling');
      assert.equal(r.sourceSha256,r.parentSourceSha256);
      assert.deepEqual(r.checks,{syntheticPassed:4,failed:0,hardwareRuns:1,usableQaWindows:1,
        pairedComparisons:0,autoAdopt:false,performanceVerdict:null});
      const prev=JSON.parse(read('trials/102/result.json'));
      assert.deepEqual(r.controller,{inputSha256:prev.controller.outputSha256,
        outputSha256:'79ecab251d4e51c7f52ab5b9912ef2298f64b602b940b8ee8921446d9a95c49d',
        minStableMs:1500,requiredReports:2});
      assert.deepEqual(r.evidence,{extent:'3840x2160',output:[3840,2160],rtTier:'1.1',requestedCap:30,
        fg:'no_request_or_route_in_samples',displayFg:0,upscalerDispatches:0,presentSamples:27,matchedMrt:108,
        dred:1,foregroundRaises:1,releaseSeq:7,interrupted:false,exitCode:0,
        wakeMs:21762,legacySlotMs:23600,matchedScene:false,
        exclusions:['capture_1','capture_2','pre_wake','pre_minute']});
      const q=r.qaBudget,round=x=>Number(x.toFixed(6));
      assert.deepEqual([q.frames,q.totalUs,q.lowUs,q.targetFps,q.minLow1Fps],[1594,60036726,636642,30,25]);
      assert.equal(q.lowCount,Math.ceil(q.frames/100));
      assert.equal(q.fps,round(q.frames*1e6/q.totalUs));
      assert.equal(q.low1Fps,round(q.lowCount*1e6/q.lowUs));
      const mean=q.totalUs/(q.frames*1000);
      assert.equal(q.meanMs,round(mean));
      assert.equal(q.needMeanCutMs,round(mean-1000/q.targetFps));
      assert.equal(q.low1MarginMs,round(1000/q.minLow1Fps-q.lowUs/(q.lowCount*1000)));
      assert.equal(q.averageMet,q.fps>=q.targetFps);
      assert.equal(q.low1Met,q.low1Fps>=q.minLow1Fps);
      assert.deepEqual([q.p95Ms,q.p99Ms,q.maxMs,q.over50ms,q.missed],[38.605,39.336,40.881,0,q.frames]);
      assert.equal(q.gpu3dPct,88.0917);
      assert.equal(q.detailedGpuTiming,false);
      for(const value of [q.fps,q.low1Fps,q.needMeanCutMs,q.low1MarginMs])
        assert(read(base+'README.md').includes(String(value)));
      for(const file of ['goal-road/lmb-focus103.mjs','goal-road/lmb-focus103.test.mjs','goal-road/lmb-focus103-source.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'),r.sha256[file]);
      }
    }
    if (r.trial === 104) {
      assert.equal(r.status,'tooling');
      assert.equal(r.sourceSha256,r.parentSourceSha256);
      assert.deepEqual(r.checks,{syntheticPassed:4,failed:0,hardwareRuns:1,usableQaWindows:1,
        pairedComparisons:0,autoAdopt:false,performanceVerdict:null});
      assert.deepEqual(r.evidence,{extent:'3840x2160',output:[3840,2160],rtTier:'1.1',requestedCap:30,
        fg:'no_request_or_route_in_samples',displayFg:0,presentSamples:27,matchedMrt:104,
        dred:'hw',pageFaults:true,autoBreadcrumbs:false,programMarkers:false,foregroundRaises:1,
        releaseSeq:7,interrupted:false,exitCode:0});
      assert.deepEqual(r.comparisonCheck,{sameExe:true,sameInputDigest:true,sameFullDigest:true,
        observable:12,matched:1,geometryCandidate:false,lightCandidate:false,
        failures:['insufficient_spatial_coverage','displaced_geometry','unmatched_geometry','local_light_or_motion'],
        reasons:['pre_wake','pre_minute'],matchedScene:false});
      const prev=JSON.parse(read('trials/103/result.json')).qaBudget;
      const q=r.qaBudget,round=x=>Number(x.toFixed(6));
      assert.deepEqual([q.frames,q.totalUs,q.lowUs,q.targetFps,q.minLow1Fps],[1596,60008268,642139,30,25]);
      assert.deepEqual([q.p95Ms,q.p99Ms,q.maxMs,q.gpu3dPct,q.detailedGpuTiming],[38.879,39.648,41.366,88.1606,false]);
      assert.equal(q.needMeanCutMs,round(q.totalUs/(q.frames*1000)-1000/q.targetFps));
      assert(Math.abs(q.low1MarginMs-(1000/q.minLow1Fps-q.lowUs/(q.lowCount*1000)))<0.00000051);
      assert.equal(q.averageMet,q.fps>=q.targetFps);
      assert.equal(q.low1Met,q.low1Fps>=q.minLow1Fps);
      assert.deepEqual(r.phases.map(p=>p.trial),[103,104]);
      assert.deepEqual(r.phases.map(p=>p.holds.map(h=>h.frames)),[[506,334,626],[510,333,625]]);
      for (const p of r.phases) {
        const all=p.trial===103?prev:q;
        assert.equal(all.missed,all.frames);
        for (const s of [all,...p.holds]) {
          assert([s.frames,s.totalUs,s.lowUs].every(x=>Number.isSafeInteger(x)&&x>0));
          assert.equal(s.fps,round(s.frames*1e6/s.totalUs));
          assert.equal(s.meanMs,round(s.totalUs/s.frames/1000));
          assert.equal(s.lowCount,Math.ceil(s.frames/100));
          assert.equal(s.low1Fps,round(s.lowCount*1e6/s.lowUs));
          assert.equal(s.over50ms,0);
          if(s!==all)assert.equal(s.within30,0);
        }
        const freeTailUs=all.totalUs-all.lowUs;
        assert.equal(p.upperFpsFreeTail,round(all.frames*1e6/freeTailUs));
        assert.equal(p.remainingMsFreeTail,round(freeTailUs/all.frames/1000-1000/30));
        for(const value of [all.fps,all.low1Fps,all.needMeanCutMs,p.upperFpsFreeTail,p.remainingMsFreeTail])
          assert(read(base+'README.md').includes(String(value)));
      }
      for(const file of ['goal-road/lmb-holds104.mjs','goal-road/lmb-holds104.test.mjs',
          'goal-road/lmb-markers104.mjs','goal-road/lmb-markers104.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'),r.sha256[file]);
      }
    }
    if (r.trial === 105) {
      assert.equal(r.status,'tooling');
      assert.equal(r.sourceSha256,r.parentSourceSha256);
      assert.deepEqual(r.checks,{syntheticPassed:9,failed:0,hardwareRuns:1,usableQaWindows:1,
        autoAdopt:false,performanceVerdict:null});
      assert.equal(r.controller.inputSha256,JSON.parse(read('trials/103/result.json')).controller.outputSha256);
      assert.equal(r.controller.outputSha256,'57f61ee242895c8f413b18aa155438589e49f41f606f00f943f2f6fb5dec1de1');
      const q=r.qaBudget,round=x=>Number(x.toFixed(6));
      assert.deepEqual([q.frames,q.totalUs,q.lowUs,q.targetFps,q.minLow1Fps],[1649,60000062,655093,30,25]);
      assert.equal(q.lowCount,Math.ceil(q.frames/100));
      assert.equal(q.fps,round(q.frames*1e6/q.totalUs));
      assert.equal(q.low1Fps,round(q.lowCount*1e6/q.lowUs));
      const mean=q.totalUs/(q.frames*1000);
      assert.equal(q.meanMs,round(mean));
      assert.equal(q.needMeanCutMs,round(mean-1000/q.targetFps));
      assert(Math.abs(q.low1MarginMs-(1000/q.minLow1Fps-q.lowUs/(q.lowCount*1000)))<0.00000051);
      assert.equal(q.averageMet,q.fps>=q.targetFps);
      assert.equal(q.low1Met,q.low1Fps>=q.minLow1Fps);
      assert.deepEqual([q.p95Ms,q.p99Ms,q.maxMs,q.over50ms,q.missed],[37.382,38.123,39.252,0,q.frames]);
      assert.deepEqual([q.gpu3dPct,q.detailedGpuTiming],[90.6162,false]);
      const a=r.account,l=a.live,pct=x=>Number(x.toFixed(5));
      assert([l.gamePct,l.dwmPct,l.otherPct,l.totalPct,l.maxTotal].every(x=>Number.isFinite(x)&&x>=0));
      assert(Math.abs(l.gamePct+l.dwmPct+l.otherPct-l.totalPct)<0.00012);
      assert(l.maxTotal>=l.totalPct);
      assert([l.samples,l.changed,l.invalidSamples,l.coveredMs,l.spanMs].every(x=>Number.isSafeInteger(x)&&x>=0));
      assert(l.samples>0&&l.changed<=l.samples+l.invalidSamples);
      assert(l.coveredMs>0&&l.coveredMs<=l.spanMs);
      assert.equal(l.coveragePct,pct(100*l.coveredMs/l.spanMs));
      assert.equal(l.continuous,l.coveredMs===l.spanMs);
      assert.equal(l.causalSpeedup,null);
      assert.equal(a.independentGamePct,q.gpu3dPct);
      assert.equal(a.difference,pct(l.gamePct-a.independentGamePct));
      assert.equal(a.closelyAligned,l.continuous&&Math.abs(a.difference)<0.5);
      const files=['goal-road/lmb-labels105-source.mjs','goal-road/lmb-account105.mjs',
        'goal-road/lmb-account105.test.mjs','goal-road/qs-competition105.ps1'];
      assert.deepEqual(Object.keys(r.sha256).sort(),files.sort());
      for(const file of files) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'),r.sha256[file]);
      }
    }
    if (r.trial === 75) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":5,"failed":0,"closedReplays":3,"intervals":32,"frames":4151,"fullyListed":188,"partiallyListed":89,"performanceVerdict":null});
      for (const file of ['goal-road/lmb-stage75.mjs', 'goal-road/lmb-stage75.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 78) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":9,"failed":0,"closedReplays":1,"intervals":11,"frames":1430,"samplesPerArm":715,"groupTotalsMatched":11,"performanceVerdict":null});
      for (const file of ['goal-road/lmb-ab78.mjs', 'goal-road/lmb-ab78.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 84) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":27,"failed":0,"closedReplays":9,"reports":150,"overlap":62,"performanceVerdict":null});
      for (const file of ['goal-road/lmb-rt84.mjs', 'goal-road/lmb-rt84.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 80) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {"syntheticPassed":55,"failed":0,"originals":31,"distinctChanges":328,"strictMatches":274,"compiled":305,"passes":2,"reduced":44,"groups":10,"lowerVgpr":9,"excludedLds":1,"performanceVerdict":null});
      for (const file of ['goal-road/lmb-rank80.mjs', 'goal-road/lmb-rank80.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 67) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {syntheticPassed: 5, failed: 0, archivedReplay: 32, performanceVerdict: null});
      for (const file of ['goal-road/lmb-gpu-blocks67.mjs', 'goal-road/lmb-tlas67-gpu.mjs', 'goal-road/lmb-tlas67-portable.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 66) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.sourceSha256, r.parentSourceSha256);
      assert.deepEqual(r.checks, {passed: 6, failed: 0, closedReplays: 2, performanceVerdict: null});
      for (const file of ['goal-road/native-budget66.mjs', 'goal-road/native-budget66.test.mjs']) {
        assert.equal(createHash('sha256').update(read(file)).digest('hex'), r.sha256[file]);
      }
    }
    if (r.trial === 63) {
      assert.equal(r.status, 'tooling');
      assert.equal(r.nativeSourceTrial, 48);
      assert.equal(r.rustTest.identityCases, 4);
      assert.equal(r.rustTest.failed, 0);
      assert(r.rustTest.passed >= r.rustTest.identityCases);
      assert.match(r.buildSha256, /^[0-9a-f]{64}$/);
      assert.deepEqual(r.diagnostic, {optIn: 'JJAM_TILE_LOG=1', events: 4096, rows: 16});
    }
    if (r.trial === 57) {
      assert.equal(r.status, 'pipeline-checked');
      assert.deepEqual(r.pipeline.shaders, ['2f03a2df10503cef', '9991e29feaa26e3e']);
      assert.equal(r.pipeline.promotedBindings, 0);
      assert.equal(r.pipeline.verifiedPlans, r.pipeline.shaders.length);
      assert.equal(r.pipeline.visualComparison, false);
      assert.equal(r.rustTest.failed, 0);
      assert.equal(r.rustTest.sunCases, 3);
      assert(read('README.md').includes('https://github.com/skuza-oss/vodka/pull/2571'));
    }
    if (r.status === 'hardware-only') {
      const h = r.hardwareTest;
      assert.equal(h.gameRun, false);
      assert(Number.isInteger(h.total) && h.total > 0);
      assert.equal(h.passed, h.total);
      assert.equal(r.rustTest.failed, 0);
      assert(r.rustTest.passedPerSetting > 0);
    }
  }
  assert.match(r.sourceSha256, /^[0-9a-f]{64}$/);
  assert(read('README.md').includes('(' + base + ')'));
  assert(read(base + 'README.md').includes(r.sourceSha256));
  if (r.status === 'measured') {
    const m = r.measurement;
    const c = JSON.parse(read(base + 'config.json'));
    assert.equal(c.fg, false);
    assert.equal(c.rt, 'hardware');
    assert.deepEqual(c.output, [3840, 2160]);
    assert(Math.abs(m.frames / m.seconds - m.fps) < 0.01);
    assert(m.low1Fps > 0 && m.low1Fps <= m.fps);
    assert.equal(m.targetFps, c.cap);
    measured++;
  } else assert.equal(r.measurement, null);
  if (n === trials.at(-1)) assert.equal(JSON.parse(read('upstream.json')).sourceSha256, r.sourceSha256);
}
console.log({trials: trials.length, measured});
if (process.argv[2]) console.log(restore(process.argv[2], '--verify'));
