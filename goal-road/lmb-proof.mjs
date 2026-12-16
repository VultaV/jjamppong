// Read-only receipt for the stability experiments. Does not launch an EXE.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {audit,sizes} from './lmb-pace-audit.mjs';
import {stage} from './water-stage.mjs';

const root=join(import.meta.dirname,'..');
const read=p=>readFileSync(join(root,p));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const text=p=>read(p).toString().replaceAll('\r\n','\n');
const dir='reports/vram/lmb-';
function checkedImage(bin,scan,expected){
  const sha=digest(read(bin));
  const receipt=text(dir+scan);
  assert.equal(sha,expected);
  assert(receipt.startsWith('SHA256 '+sha.toUpperCase()+'\n'));
  assert(receipt.includes(' found no threats.\nExitCode 0\n'));
  return sha;
}
export function proof(){
  const profiles=['recovery-quality','pace-quality','anchor-quality','pace-probe'];
  const stages=profiles.map(name=>stage(false,name));
  stages.slice(1).forEach((s,i)=>assert.equal(s.origin,stages[i].output));
  assert.equal(stages.at(-1).output,'2c5372c123d96d735b35490e8897ae24a52256154dec5fdb00d188b7359e170e');
  const images={
    release:checkedImage('bench-lmb-anchor/target/release/vodka.exe','anchor/release-scan.log',
      '7c35b2ce37275aae9536bde10e477f0d926031bc00677b9556c8eddd8bc07865'),
    hardware:checkedImage('bench-lmb-probe/target/debug/deps/larp_gpu-0e3959a110f593a5.exe','probe/probe-scan.log',
      '81f031d7571f98af7ede7a1b894c727c748c05534a977f9612a0ca47bad7290e'),
    replay:checkedImage(dir+'pace/pace-replay.exe','pace/replay-scan.log',
      '693f27fe9d756dc588501b8ae4d52ca4c3ce06889da904404712b782ad12a796')
  };
  const a=audit();
  assert.deepEqual(JSON.parse(text(dir+'pace/trace15.json')),a);
  assert.equal(digest(sizes()),a.burst.sizesSha256);
  const hw=text(dir+'probe/hardware.log');
  assert(hw.includes('D3D12 adapter: AMD Radeon RX 9070 XT'));
  assert(hw.includes('RT probe scheduled=19595264 limited_frames=2 bypasses=1 remaining=1 geometry=0 dead=0'));
  assert(hw.includes('test result: ok. 1 passed; 0 failed;'));
  const files=['probe/hardware.log','pace/trace15.json','pace/replay.ndjson','anchor/test-renderer.log',
               'anchor/test-input.log','anchor/tests-anchor.txt','anchor/release.log'];
  for(const [file,n] of [['anchor/test-renderer.log',75],['anchor/test-input.log',11]]){
    assert(text(dir+file).includes('test result: ok. '+n+' passed; 0 failed;'));
  }
  const test=text(dir+'anchor/tests-anchor.txt');
  assert(test.includes('ℹ pass 556\nℹ fail 0\n')&&test.includes('ℹ skipped 0\n'));
  return {schema:1,profiles:Object.fromEntries(profiles.map((p,i)=>[p,stages[i].output])),
      images,results:Object.fromEntries(files.map(f=>[f,digest(read(dir+f))])),
      limitations:['No game launch','No measured FPS change','No DRED attribution','No image-quality or PortWatch score']};
}
if(import.meta.main){
  const result=proof();
  if(process.argv[2]==='verify'){
    assert.deepEqual(result,JSON.parse(text(dir+'anchor/receipt.json')));
    console.log('Verified stage sources, scanned binaries, pad-15 trace and test records.');
  }else console.log(JSON.stringify(result,null,2));
}
