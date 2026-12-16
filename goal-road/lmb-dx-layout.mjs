// Recompute trial 21 PSO identities from the translated bytecode. The only
// signatures this helper can bind are the four built into rdna-analyze.cpp.
// The AMD helper accepts shader bytes via stdin, never cache blobs or paths.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {lstatSync} from 'node:fs';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {key,validateBlob,validateStats,delta} from './rdna.mjs';
import {parseVsh5,blake3} from './remat-cache.mjs';

const lab=join(base,'reports/atlas/rdna'),exe=join(lab,'rdna-B.exe');
const cache=join(base,'play-lmb/tests/pad-21/cache');
const sweepPath=join(base,'reports/vram/lmb-profile/sweep.json');
const sweepHash='6833736f8e2383ed6c2e1623e05ff913234fce50814843a72a9174b6af13966f';
const rdnaHash='72c650ae5a0547505ece194926396e965c945f8529fdc46fb946700161982a06';
const staticSignatures={
  'light-static':'f885288e36f9db18f57c33122136c0ede15ae4242ed2b3b1b82bb995506c883c',
  'shadow-static':'8cdc73c22f8b6848b1d2d6c709a60004ec63d569d91739667ccb913426783363'
};
function pinned(p,digest){
  const b=read(p);
  assert.equal(sha(b),digest,p);
  return b;
}
function records(){
  const {runs}=JSON.parse(pinned(sweepPath,sweepHash));
  assert.equal(Object.keys(runs.auto).length,88);
  return runs;
}
function helper(){
  const prior=JSON.parse(pinned(join(lab,'driver.json'),rdnaHash));
  const {source,device,hashes,signatures}=prior;
  pinned(join(import.meta.dirname,'rdna-analyze.cpp'),source);
  for(const [name,h] of Object.entries(hashes))pinned(join(lab,name),h);
  const scan=read(exe+'.scan.txt').toString();
  assert(scan.includes('Source SHA256 '+source.toUpperCase())&&scan.includes('Test SHA256 '+hashes['rdna-B.exe'].toUpperCase()));
  assert(scan.includes(exe+' found no threats.')&&scan.trimEnd().endsWith('ExitCode 0'));
  function request(mode,program){
    pinned(exe,hashes['rdna-B.exe']);
    let input=Buffer.alloc(0);
    if(program){
      const length=Buffer.alloc(4);
      length.writeUInt32LE(program.length);
      input=Buffer.concat([length,program]);
    }
    return JSON.parse(execFileSync(exe,[device.luid,mode],{cwd:lab,windowsHide:true,input,timeout:30000,maxBuffer:1<<16}));
  }
  const layouts={};
  for(const name of ['light','shadow','light-static','shadow-static']){
    const {stage,serialized}=request('layout-'+name);
    assert.equal(stage,'layout');
    assert.match(serialized,/^(?:[a-f0-9]{2})+$/);
    const rs=Buffer.from(serialized,'hex');
    assert.equal(sha(rs),signatures[name]?.sha256??staticSignatures[name]);
    layouts[name]=rs;
  }
  return {layouts,device,request};
}
function verifiedBytes(bytes,entry){
  assert(Buffer.isBuffer(bytes)&&bytes.length===entry.bytes&&bytes.length<=1<<20,'wrong DXIL length');
  const program=Buffer.from(bytes);
  assert.equal(blake3(program).toString('hex'),entry.dxil,'wrong DXIL digest');
  return program;
}
function cached(entry){
  const {id,key:k}=entry;
  assert(entry.hit&&entry.container.startsWith(id));
  assert.match(k,/^[0-9a-f]{64}$/);
  const b=read(join(cache,'shaders',k.slice(0,2),k.slice(2)));
  const meta=parseVsh5(k,b);
  assert.equal(meta.stage,7);
  return verifiedBytes(b.subarray(12,12+meta.dxilBytes),entry);
}
function blobAt(pso){
  assert.match(pso,/^[0-9a-f]{32}$/);
  const file=join(cache,'pipelines/blobs',pso.slice(0,2),pso.slice(2));
  const stat=lstatSync(file,{throwIfNoEntry:false});
  if(!stat)return null;
  assert(stat.isFile()&&stat.size>32&&stat.size<=32<<20);
  return read(file);
}
// Preserve all matches. Two layouts found in a cumulative cache must never
// be conflated by taking the first one that happens to produce a hit.
export function layoutMatches(layouts,program,lookup){
  const matches=[];
  for(const [kind,rs] of Object.entries(layouts)){
    const pso=key(rs,program),blob=lookup(pso);
    if(blob!==null)matches.push({kind,pso,root:sha(rs),blob:validateBlob(blob)});
  }
  return matches;
}
export function auditLayouts(){
  const {auto}=records(),{layouts}=helper();
  const rows=Object.values(auto).map(e=>{
    const program=cached(e);
    return {id:e.id,cacheKey:e.key,sha256:sha(program),matches:layoutMatches(layouts,program,blobAt)};
  });
  const count=n=>rows.filter(row=>row.matches.length===n).length;
  return {
    scope:'Only the four layouts serialized by rdna-B. A matching cached key corroborates a layout, not an in-game dispatch. Missing matches say nothing about other signatures.',
    sweep:sweepHash,signatures:Object.fromEntries(Object.entries(layouts).map(([kind,b])=>[kind,sha(b)])),
    total:rows.length,unique:count(1),unmatched:count(0),ambiguous:rows.length-count(0)-count(1),rows
  };
}
// Both arguments are raw DXIL buffers from the same pinned translation
// sweep. This checks provenance. The caller must assess semantic suitability
// separately. The API never installs an override or submits graphics work.
export function driverPair(id,mode,baseline,candidate){
  const runs=records();
  assert(typeof id==='string'&&Object.hasOwn(runs.auto,id),'unrecognized shader');
  assert(id!=='6697dff15287e544','retired shader');
  assert(typeof mode==='string'&&mode!=='auto'&&Object.hasOwn(runs,mode),'unrecognized profile');
  const a=runs.auto[id],b=runs[mode][id];
  assert(a.container===b.container&&a.build===b.build&&a.stripped===b.stripped);
  assert(a.dxil!==b.dxil&&a.key!==b.key&&a.rules!==b.rules,'unchanged translation');
  const original=verifiedBytes(baseline,a),changed=verifiedBytes(candidate,b);
  assert(original.equals(cached(a)),'different trial 21 baseline');
  const {layouts,request,device}=helper();
  const matches=layoutMatches(layouts,original,blobAt);
  assert.equal(matches.length,1,'no unique trial 21 layout');
  const witness=matches[0],{kind,pso}=witness;
  const candidateKey=key(layouts[kind],changed);
  assert.notEqual(candidateKey,pso);
  assert.deepEqual(request('probe'),device);
  const compile=program=>validateStats(request(kind,program));
  const before=compile(original),after=compile(changed);
  assert.deepEqual(compile(changed),after);
  assert.deepEqual(compile(original),before);
  return {id,mode,device,witness,passes:2,baseline:{sha256:sha(original),key:pso,stats:before},
    candidate:{sha256:sha(changed),key:candidateKey,stats:after},delta:delta(before,after)};
}
if(import.meta.main){
  assert.deepEqual(process.argv.slice(2),['audit']);
  console.log(JSON.stringify(auditLayouts(),null,2));
}
