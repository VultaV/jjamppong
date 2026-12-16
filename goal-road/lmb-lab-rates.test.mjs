import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {ratePair,verifiedRates,readRates} from './lmb-lab-rates.mjs';
import {base,read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';

test('Lab floors the tail count and quantizes each interval before computing rates',()=>{
  const {local,labDisplay}=ratePair([...Array(395).fill(33333),60004,60004,60004,50004],30);
  assert.equal(local.low1Count,4);
  assert.equal(local.low1Us,230016);
  assert.equal(local.slowestMs,60.004);
  assert.equal(labDisplay.low1Count,3);
  assert.equal(labDisplay.low1Fps,16.7);
  const fixture=ratePair(Array(3000).fill(20024),60);
  assert.equal(fixture.labDisplay.low1Fps,50);
  assert.equal(fixture.local.low1MeetsTarget,false);
  assert.throws(()=>ratePair(Array(300).fill(5000000),60));
  assert.throws(()=>ratePair(Array(299).fill(20024),60));
});

test('two closed FSR minutes reproduce the recorded values',()=>{
  for(const [n,avg,low1,slow] of [['17',37.2,35.3,29.545],['18',37.1,34.2,31.408]]){
    const r=readRates(n);
    assert.equal(r.local.slowestMs,slow);
    assert.equal(r.local.low1Count,23);
    assert.equal(r.labDisplay.low1Count,22);
    assert.equal(r.labDisplay.fps,avg);
    assert.equal(r.labDisplay.low1Fps,low1);
  }
});

test('reject mismatched data, receipts, results or exit status',()=>{
  const {run,req}=location('lmb-pad-17'),folder=join(base,'reports/vram/lmb-anchor');
  const input={req,exit:JSON.parse(read(join(run,'exit.json'))),receipt:read(join(folder,'review-17.json')),
    metrics:JSON.parse(read(join(folder,'metrics-17.json'))),memory:read(join(folder,'memory-17.ndjson')),
    log:read(join(run,'play.log.err')),frames:read(join(run,'frametimes.us'))};
  for(const key of ['frames','receipt','memory','log'])
    assert.throws(()=>verifiedRates('17',{...input,[key]:Buffer.concat([Buffer.from(input[key]),Buffer.from(' ')])}),/SHA-256/);
  assert.throws(()=>verifiedRates('18',input));
  assert.throws(()=>verifiedRates('17',{...input,exit:{code:1,signal:null}}),/closed trial/);
  input.metrics.tail.count++;
  assert.throws(()=>verifiedRates('17',input),/count/);
});
