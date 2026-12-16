import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,copyFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,basename} from 'node:path';
import {verifyIdle,prepareIdle,Unsettled} from './idle-scene.mjs';

const runs=['2026-12-15T15-10-29-642Z-4k30-lmb-pad-1','2026-12-15T15-24-18-258Z-4k30-lmb-pad-2'];
function shot(run,id){
  const file=resolve(import.meta.dirname,'../play-lmb/logs',runs[run-1],'frames/frame-'+id+'.png');
  return {file,id,digest:createHash('sha256').update(readFileSync(file)).digest('hex')};
}
test('Both independently captured car spawns match in all zones',async()=>{
  const frame=shot(2,2048);
  assert.equal(frame.digest,'fdc0dad0f4c0899c00e7e6af8c602b8cacfa7a976d45e82d00cc370557c0834e');
  for(const [a,b] of [[shot(1,1781),shot(1,2048)],[frame,shot(2,4096)],[shot(1,4096),shot(1,8192)]]){
    const r=await verifyIdle(a,b);
    assert.deepEqual(r.frames,[a.id,b.id]);
    assert(r.minCorrelation.every(n=>n>=.95)&&r.minStill>=.98&&r.maxMeanChange<=12);
  }
});
test('Black screen, PLAYER and loading scenes cannot authorize an action',async()=>{
  for(const n of [1,256,512,1024])
    await assert.rejects(verifyIdle(shot(2,n),shot(2,2048)),/contrast|mismatch/);
  await assert.rejects(verifyIdle(shot(1,1781),shot(1,8192)),/motion/);
});
test('Require both digests, correct frame names, one run and increasing frame ids',async()=>{
  const a=shot(1,1781),b=shot(1,2048);
  for(const bad of [undefined,'',b.digest.toUpperCase(),'0'.repeat(64)]){
    await assert.rejects(verifyIdle({...a,digest:bad},b),/digest/);
    await assert.rejects(verifyIdle(a,{...b,digest:bad}),/digest/);
  }
  await assert.rejects(verifyIdle(b,a),/ordered/);
  await assert.rejects(verifyIdle(a,a),/ordered/);
  await assert.rejects(verifyIdle(a,shot(2,2048)),/session/);
  await assert.rejects(verifyIdle(a,{...b,id:2049}),/frame/);
});
test('Prepared observation preserves the complete replay result and is one-shot',async()=>{
  const a=shot(2,2048),b=shot(2,4096);
  const expected=await verifyIdle(a,b);
  const check=await prepareIdle(a);
  Object.assign(a,shot(1,1781)); // callers cannot redirect the prepared image
  const pending=check(b);
  await assert.rejects(check(b),/consumed/);
  assert.deepEqual(await pending,expected);
});
test('Prepared observations keep ordering, digest, scene and motion checks',async()=>{
  const a=shot(1,1781),b=shot(1,2048);
  await assert.rejects(prepareIdle({...a,digest:b.digest}),/digest/);
  for(const [candidate,reason] of [
    [a,/ordered/],[shot(2,2048),/session/],[{...b,digest:a.digest},/digest/],
    [shot(1,8192),err=>err instanceof Unsettled&&err.frames.join()=== '1781,8192'&&/motion/.test(err.message)]
  ]){
    const check=await prepareIdle(a);
    await assert.rejects(check(candidate),reason);
    await assert.rejects(check(b),/consumed/);
  }
  const wrong=await prepareIdle(shot(2,1024));
  await assert.rejects(wrong(shot(2,2048)),/contrast|mismatch/);
});
test('A changed PNG after preparation blocks the command despite cached pixels',async t=>{
  const dir=mkdtempSync(resolve(tmpdir(),'jjam-idle-test-'));
  t.after(()=>rmdirSync(dir));
  const [a,b]=[shot(1,1781),shot(1,2048)].map(frame=>{
    const file=resolve(dir,basename(frame.file));
    copyFileSync(frame.file,file);
    return {...frame,file};
  });
  try{
    const check=await prepareIdle(a);
    copyFileSync(b.file,a.file);
    await assert.rejects(check(b),err=>!(err instanceof Unsettled)&&/digest mismatch/.test(err.message));
  }finally{
    unlinkSync(a.file);
    unlinkSync(b.file);
  }
});
