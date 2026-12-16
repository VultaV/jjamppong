import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {variant} from '../goal-cone/variant.mjs';
import {base,read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {waterCommands,waterSelection} from './lmb-water-review.mjs';

const dir=join(base,'reports/vram/lmb-profile');
const {run}=location('lmb-pad-29');
const log=read(join(run,'play.log.err')).toString();
const {window}=JSON.parse(read(join(dir,'review-29.json')));
const gpu=JSON.parse(read(join(dir,'gpu-29.json')));
const [pair]=JSON.parse(read(join(dir,'pack-31.json'))).pairs;
const folder=join(base,'variants/lmb-water-31');
const select=text=>waterSelection(text,29,variant,pair,window);
const decode=text=>waterCommands(text,window,gpu);

test('recomputes cone load and binds path, size, BLAKE3, FNV and kept status',()=>{
  const s=select(log);
  assert.equal(s.file,join(variant,pair.file));
  assert.equal(s.sha256,pair.before);
  assert.equal(s.bytes,5300);
  assert.equal(s.blake3Prefix,'f804aed244f80efa');
  assert.equal(s.vkd3dHash,'9e3e6bb0b63b93fd');
  assert.equal(s.digest,'kept');
  assert.equal(s.loadedUtc.length,1);
  assert.throws(()=>waterSelection(log,31,folder,pair,window),/inventory/);
  for(const change of [line=>line.replace('5300','5301'),line=>line.replace('kept','changed'),
    line=>line.replace(s.file,'other.dxil'),line=>line.replace(s.blake3Prefix,'f'.repeat(16)),
    line=>line.replace(s.vkd3dHash,'f'.repeat(16)),line=>line.replace(s.loadedUtc[0],window.endUtc),
    ()=>'',line=>line+'\nshader replacement refused']){
    const changed=log.split('\n').map(line=>line.includes('shader replaced hash="'+s.shader+'"')?change(line):line);
    assert.throws(()=>select(changed.join('\n')));
  }
});
test('synthetic #31 line checks the other DXIL against the pinned package without starting a run',()=>{
  const text=log.replaceAll(variant,folder)
    .replace('size=5300 blake3=f804aed244f80efa vkd3d_hash=9e3e6bb0b63b93fd',
             'size=5296 blake3=e9b194a9b0442d8d vkd3d_hash=332ec5df69571daa');
  const selected=waterSelection(text,31,folder,pair,window);
  assert.equal(selected.sha256,pair.after);
  assert.equal(selected.file,join(folder,pair.file));
  assert.throws(()=>waterSelection(text,31,folder,{...pair,after:pair.before},window));
});
test('#29 clips both batch edges exactly and treats GPU omission as unavailable',()=>{
  const data=decode(log);
  assert.equal(data.lastDrain,6496);
  assert.deepEqual(data.programs.map(p=>p.apiCalls),[2116,2116,2116,8464]);
  for(const p of data.programs){
    assert.equal(p.commands,window.frames);
    assert.equal(p.counters,window.frames);
    assert.equal(p.commandsPerSecond,35.25609);
    assert.deepEqual(p.commandsByThird,[706,705,705]);
    assert.equal(p.gpu,null);
  }
  const timed=structuredClone(gpu);
  timed.queues.graphics.entries.push({stage:'compute',hash:data.programs[0].shader,reports:1,framesListed:180,listedMsPerFrame:0.004});
  assert.deepEqual(waterCommands(log,window,timed).programs[0].gpu,
    {reports:1,framesListed:180,listedMsPerFrame:0.004,allReports:false});
});
test('rejects fallback, altered tile shape, missing indirect coverage, drops and incomplete drains',()=>{
  assert.throws(()=>decode(log.replaceAll('shader="1aa247ed3653b616" variant="replacement"','shader="1aa247ed3653b616" variant="translation"')),/variant/);
  assert.throws(()=>decode(log.replaceAll('gx=20 gy=12','gx=20 gy=13')),/grid/);
  for(const key of ['5dc3b25986622949','6f225b641c5b0708']){
    assert.throws(()=>decode(log.replaceAll('shader="'+key+'"','shader="6871d6e4b3ac9a10"')),/missing camera-third/);
  }
  assert.throws(()=>decode(log.replace('keys=5 dropped=0','keys=5 dropped=1')),/dropped/);
  assert.throws(()=>waterCommands(log,{...window,first:4381,last:6496},gpu),/not closed/);
});
