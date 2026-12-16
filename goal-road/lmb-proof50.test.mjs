import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {hardware,proof} from './lmb-proof50.mjs';
const lab=join(base,'reports/vram/lmb-hold50');
test('the four allocation runs and both journals match the compiled probe and source tree',()=>{
 const p=proof();
 assert.deepEqual(p,JSON.parse(read(join(lab,'proof-50.json'))));
 assert.equal(p.gameRun,false);assert.equal(p.deviceLossFixed,null);assert.equal(p.fps,null);
});
test('a pressure run cannot substitute for a stale budget; real errors reject the run',()=>{
 const text=read(join(lab,'hw-pressure.log')).toString();
 assert.equal(hardware(text,'pressure').pressure,49);
 assert.throws(()=>hardware(text,'stale'));
 assert.throws(()=>hardware(text.replace('0 failed','1 failed'),'pressure'));
 assert.throws(()=>hardware(text+'\nFAILED\n','pressure'));
 assert.throws(()=>hardware(text+'\ndevice removed\n','pressure'));
 assert.throws(()=>hardware(text.replace('remaining=0','remaining=1'),'pressure'));
});

