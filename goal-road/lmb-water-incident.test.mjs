import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {incidentEvidence,hitchOffset,registration} from './lmb-water-incident.mjs';

test('retained dock snapshot belongs to the same run as registration and layout',()=>{
  const evidence=incidentEvidence();
  assert.deepEqual(JSON.parse(JSON.stringify(evidence)),evidence);
  const {time,replacement,originalInput}=evidence;
  assert.equal(time.start.utc,'2026-12-15T12:36:51.054131Z');
  assert.equal(replacement.load.utc,'2026-12-15T12:36:58.137357Z');
  assert.equal(time.firstLayout.utc,'2026-12-15T12:48:22.716018Z');
  assert.equal(time.appshotUtc,'2026-12-15T12:57:09.250Z');
  assert.deepEqual(time.bracketingPresentReports.map(r=>r.line),[6861,6899]);
  assert.equal(time.firstNearbyHitch.loggedEndOffsetMs,540.975);
  assert.equal(time.firstNearbyHitch.estimatedStartOffsetMs,147.475);
  assert.equal(replacement.load.size,5300);
  assert.equal(replacement.load.blake3Prefix,replacement.physicalBlake3.slice(0,16));
  assert.equal(replacement.controls.length,2);
  for(const c of replacement.controls)assert.equal(c.blake3Prefix,replacement.load.blake3Prefix);
  assert(replacement.equalsBefore&&!replacement.equalsAfter);
  assert.notEqual(originalInput.incidentCacheSha256,originalInput.referenceCacheSha256);
  assert(originalInput.identical);
  assert.equal(originalInput.containerBlake3.slice(0,16),evidence.shader);
  assert.equal(evidence.directRecords,0);
});

test('hitch offsets keep microseconds and distinguish interval start and end',()=>{
  assert.deepEqual(hitchOffset('2026-12-15T12:57:09.249999Z',12.5),{
    loggedEndOffsetMs:-0.001,estimatedStartOffsetMs:-12.501
  });
  assert.throws(()=>hitchOffset('2026-12-15T12:57:09.790975',393.5));
  assert.throws(()=>hitchOffset('2026-12-15T12:57:09.790975Z',-2));
});

test('a similar path, a changed byte, or a second registration must not pass',()=>{
  const path=join(base,'variants/cone/1aa247ed3653b616.compute.dxil');
  const binary=read(path),copy=Buffer.from(binary);
  copy[0]^=1;
  const row='2026-12-15T12:36:58.137357Z  INFO larp_gpu::shader_replace: shader replaced hash="1aa247ed3653b616" stage="compute" file='+path+' size=5300 blake3=f804aed244f80efa vkd3d_hash=9e3e6bb0b63b93fd digest="kept" structure_views=none';
  assert.equal(registration([row],binary).size,5300);
  assert.throws(()=>registration([row],copy));
  assert.throws(()=>registration([row,row],binary));
  assert.throws(()=>registration([row.replace('cone','alt')],binary));
  assert.throws(()=>registration([row.replace('5300','5301')],binary));
});
