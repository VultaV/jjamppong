import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {join} from 'node:path';
import {base} from './vram-package.mjs';
import {playerHash} from './launch.mjs';
import {anchorEnv,anchorRequest,anchorEngine,profileEngine,profileSource} from './pilot-quality.mjs';
import {assertSafeSubmission} from './water-run.mjs';

const paths={data:'d',trace:'t',cache:'c',frames:'f'};
const qa={JJAM_QA_PAD:'1',JJAM_QA_LOCAL:'1',JJAM_QA_MINUTE:'1',JJAM_QA_PARKED:'v457',JJAM_LMB_REPORT:'1'};
const folder=join(base,'variants','fixture-22');
const receipt='ac'.repeat(32);
const original={...anchorEnv(paths,{larp_shader_replace:folder},profileEngine),...qa};
const modified={...original,LARP_SHADER_REPLACE:folder};
const job={...anchorRequest(profileEngine),balance:'lmb-pad-21',qaPad:true,isolatedPad:true,
  waterReport:true,parkedFixture:'v457',playerHash,lmbReport:true,
  verified:{engine:profileEngine,source:profileSource}};
const arm22={...job,balance:'lmb-pad-22'};

test('original shader path stays exclusive outside certified trials',()=>{
  assert.equal(original.LARP_SHADER_REPLACE,join(base,'variants','cone'));
  for(const req of [anchorRequest(profileEngine),job,{...job,balance:'lmb-pad-24'}]){
    assertSafeSubmission(original,req);
    for(const zeroProduct of [undefined,null,receipt])
      assert.throws(()=>assertSafeSubmission(original,{...req,zeroProduct}),/requires the pad-22/);
    assert.throws(()=>assertSafeSubmission(modified,req));
    assert.throws(()=>assertSafeSubmission({...original,larp_shader_replace:folder},req));
  }
  const anchor={...anchorEnv(paths,{},anchorEngine),...qa};
  const plain={...anchorRequest(anchorEngine),balance:'lmb-pad-22'};
  assertSafeSubmission(anchor,plain);
  assert.throws(()=>assertSafeSubmission(anchor,{...plain,zeroProduct:receipt}),/requires the pad-22/);
  assert.throws(()=>assertSafeSubmission({...anchor,LARP_SHADER_REPLACE:folder},plain));
});

test('missing or malformed pad-22 evidence fails before any package read',()=>{
  assert.throws(()=>assertSafeSubmission(modified,arm22),/missing zero product/);
  for(const zeroProduct of [null,'',receipt.toUpperCase(),receipt.slice(1),receipt+' ',{receipt}])
    assert.throws(()=>assertSafeSubmission(modified,{...arm22,zeroProduct}));
});

test('pad-22 checks both path and live certificate on each pass without using real shaders',t=>{
  // Only this synchronous test sees the fixture. A new certificate at the
  // final pass must invalidate a job which passed the earlier check.
  const fixture=new URL('./fixture-zero-control.mjs',import.meta.url).href;
  const hooks=registerHooks({
    resolve(name,context,next){
      if(name==='./lmb-zero-pack.mjs'&&context.parentURL===new URL('./water-run.mjs',import.meta.url).href)
        return {url:fixture,format:'module',shortCircuit:true};
      return next(name,context);
    },
    load(url,context,next){
      if(url!==fixture)return next(url,context);
      const cert={folder,receipt};
      const answers=[cert,cert,cert,{folder,receipt:'bd'.repeat(32)},
        {folder:'relative',receipt},{folder:original.LARP_SHADER_REPLACE,receipt}];
      return {format:'module',shortCircuit:true,source:'const replies='+JSON.stringify(answers)+'; export function zeroPackage(){return replies.shift()}'};
    },
  });
  t.after(()=>hooks.deregister());
  const req={...arm22,zeroProduct:receipt};
  assertSafeSubmission(modified,req);
  assert.throws(()=>assertSafeSubmission(original,req));
  assert.throws(()=>assertSafeSubmission(modified,{...req,zeroProduct:'00'.repeat(32)}),/certificate mismatch/);
  assert.throws(()=>assertSafeSubmission(modified,req),/certificate mismatch/);
  assert.throws(()=>assertSafeSubmission(modified,req),/distinct absolute/);
  assert.throws(()=>assertSafeSubmission(original,req),/distinct absolute/);
});
