import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {inputArgs} from './lmb-input.mjs';
import {drawnPlan} from './lmb-drawn.mjs';
import {waterCache} from './warm.mjs';

const run='play-lmb/logs/2026-12-15T16-16-06-519Z-4k60-lmb-pad-8/';
const prior='play-lmb/tests/pad-8/',work='play-lmb/tests/pad-10/';
const reports='reports/vram/lmb-pilot/',name='cache/pipelines/drawn-pipelines.txt';
const receipt=reports+'drawn-pad-10.json';
const inputs=[prior+name,prior+'started.json',run+'request.json',run+'exit.json',
  reports+'seed-pad-8.json',reports+'warm-pad-8.json'];

// Test only the tiny local records, never stage game data or run a title.
function fixture(t){
  const parent=fs.realpathSync.native(tmpdir());
  const folder=fs.mkdtempDisposableSync(join(parent,'jjam-drawn-'));
  const root=folder.path;
  t.after(()=>{
    assert.equal(dirname(fs.realpathSync.native(root)),parent);
    assert(root.startsWith(join(parent,'jjam-drawn-')));
    folder.remove();
  });
  const local=rel=>join(root,rel);
  for(const rel of inputs){
    fs.mkdirSync(dirname(local(rel)),{recursive:true});
    fs.copyFileSync(resolve(import.meta.dirname,'..',rel),local(rel),fs.constants.COPYFILE_EXCL);
  }
  fs.mkdirSync(local(work+'cache/pipelines/blobs'),{recursive:true});
  const base=JSON.parse(fs.readFileSync(local(reports+'warm-pad-8.json')));
  const record={...base,mode:'lmb-pad-10'},cache=local(work+'cache');
  const create=()=>drawnPlan(root,true).finish(cache,record);
  const check=()=>drawnPlan(root,false).finish(cache,record);
  return {root,local,cache,record,create,check};
}
test('drawn is explicit and bound to the new lab arm',()=>{
  assert.deepEqual(inputArgs(['pad-9']),{arm:'pad-9',drawn:false});
  assert.deepEqual(inputArgs(['pad-10','--drawn']),{arm:'pad-10',drawn:true});
  for(const args of [[],['pad-10'],['pad-10','--other'],['pad-10','--drawn','--drawn'],
    ['pad-8','--drawn'],['pad-9','--drawn'],['pad-11','--drawn'],['../pad-10','--drawn']])
    assert.throws(()=>inputArgs(args));
  for(const [arm,lab,drawn] of [['pad-10',false,true],['pad-10',true,false],
    ['pad-10',true,1],['pad-8',true,true],['control',false,true]])
    assert.throws(()=>waterCache(false,arm,lab,drawn),/drawn history|boolean/);
});
test('one exclusive, byte-identical text copy with independent proof and read-only recheck',t=>{
  const {local,create,check}=fixture(t);
  const priorBytes=fs.readFileSync(local(prior+name));
  create();
  const proof=JSON.parse(fs.readFileSync(local(receipt)));
  assert.equal(proof.keys,1235);
  assert.equal(proof.bytes,40755);
  assert.equal(proof.sha256,'e1fdb79c8e38faa3dd4df83d656e65ef697225ed54d6d4d536f396953d3bea52');
  const times=()=>[prior+name,work+name,receipt].map(f=>fs.statSync(local(f),{bigint:true}).mtimeNs);
  const before=times();
  check();
  assert.throws(create);
  assert.deepEqual(times(),before);
  for(const rel of [prior+name,work+name])assert.deepEqual(fs.readFileSync(local(rel)),priorBytes);
  assert.deepEqual(fs.readdirSync(local(work+'cache/pipelines')).sort(),['blobs','drawn-pipelines.txt']);
});
test('source identity, clean exit, save and warm records are verified again at copy time',t=>{
  const {root,cache,record,local}=fixture(t);
  const plan=drawnPlan(root,true);
  assert.throws(()=>plan.finish(cache,{...record,sha256:'0'.repeat(64)}));
  assert.throws(()=>plan.finish(cache,{...record,mode:'lmb-pad-8'}));
  assert.throws(()=>plan.finish(local(prior+'cache'),record));
  for(const file of inputs){
    const bytes=fs.readFileSync(local(file)),other=Buffer.from(bytes);
    other[0]^=1;
    fs.writeFileSync(local(file),other);
    assert.throws(()=>plan.finish(cache,record));
    fs.writeFileSync(local(file),bytes);
  }
  assert(!fs.existsSync(local(work+name))&&!fs.existsSync(local(receipt)));
});
test('never amend a previous launch or accept extra cache files or linked outputs',t=>{
  const {local,create,check}=fixture(t);
  for(const rel of [work+'started.json',work+'cache/pipelines/created-pipelines.bin',work+name,receipt]){
    fs.writeFileSync(local(rel),'existing',{flag:'wx'});
    assert.throws(create);
    assert.equal(fs.readFileSync(local(rel),'utf8'),'existing');
    fs.unlinkSync(local(rel));
  }
  create();
  const extra=local('hard-link');
  for(const rel of [prior+name,work+name,receipt]){
    fs.linkSync(local(rel),extra);
    assert.throws(check);
    fs.unlinkSync(extra);
    check();
  }
  for(const rel of [work+name,receipt]){
    const bytes=fs.readFileSync(local(rel));
    fs.appendFileSync(local(rel),'0');
    assert.throws(check);
    fs.writeFileSync(local(rel),bytes);
  }
  check();
});
