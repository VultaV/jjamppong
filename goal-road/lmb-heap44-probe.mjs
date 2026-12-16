// Produce a separate test-only crate and an allocation-only text fixture.
// Test files contain sizes and sequence numbers. No game content is copied.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {incident} from './lmb-incident44.mjs';
import {decodeTiles} from './pilot-tile-log.mjs';
import {lmb053Submit} from './lmb-053-submit.mjs';
import {lmbRtPool44} from './lmb-rt-pool44.mjs';
import {refit44,list44} from './lmb-refit44.mjs';

const lab=resolve('D:/Jjamppong-Builds/lmb-053-submit');
const control=join(import.meta.dirname,'../bench-lmb-triple');
const src=join(lab,'src'), dst=join(lab,'probe44');
const patches=new Map([['crates/larp-gpu/src/heaps.rs',lmbRtPool44],['crates/larp-gpu/src/rt.rs',refit44],
  ['crates/larp-gpu/src/list.rs',list44],['crates/larp-hle/src/modules/dstorage.rs',lmb053Submit]]);
const eventsPath='crates/larp-gpu/src/heap44-events.txt';
export function fixture(trace){
 assert(trace.available && !trace.wrapped && !trace.missed);
 const active=new Map(), rows=[];
 let n=0,t=0;
 for(const x of trace.events){
  const id=[x.generation,x.slot,x.offset,x.bytes].join('/');
  if(x.action==='take'){
   assert(!active.has(id) && !t);
   active.set(id,n++);
   rows.push([1,x.bytes,x.slot,x.offset].join(' '));
  }else if(x.action==='returning'){
   assert(active.has(id));
   rows.push('2 '+active.get(id));
   active.delete(id); t++;
  }
 }
 assert(n===6069 && t===2903);
 return Buffer.from(rows.join('\n')+'\n');
}

if(import.meta.main){
 const [mode,...rest]=process.argv.slice(2);
 assert(process.platform==='win32' && ['stage','verify'].includes(mode) && !rest.length);
 const proof=await incident();
 const journal=decodeTiles(fs.readFileSync(join(location('lmb-pad-44').run,'play.log.err'),'utf8'));
 const data=fixture(journal);
 const fixtureRust=fs.readFileSync(join(import.meta.dirname,'lmb-heap44-probe.rs'));
 const generated=new Map(), diff=[];
 for(const dir of [lab,src])assert(!fs.lstatSync(dir).isSymbolicLink());
 for(const entry of fs.readdirSync(src,{recursive:true,withFileTypes:true})){
  assert(entry.isDirectory()||entry.isFile());
  if(!entry.isFile())continue;
  const file=join(entry.parentPath,entry.name);
  const rel=file.slice(src.length+1).replaceAll('\\','/');
  const current=fs.readFileSync(file);
  const baseline=fs.readFileSync(join(control,rel));
  const patch=patches.get(rel);
  if(patch){
   assert.equal(sha(current),sha(patch(baseline.toString())),rel);
   diff.push({file:rel,before:sha(baseline),after:sha(current)});
  }else assert(baseline.equals(current),rel);
  generated.set(rel,rel.endsWith('/heaps.rs')?Buffer.concat([current,Buffer.from('\n'),fixtureRust]):current);
 }
 assert.equal(generated.size,1008);
 assert.equal(diff.length,4);
 assert(!generated.has(eventsPath));generated.set(eventsPath,data);
 if(mode==='stage'){
  assert(!fs.existsSync(dst)); fs.mkdirSync(dst);
  for(const [rel,bytes] of generated){
   const path=join(dst,rel);
   fs.mkdirSync(dirname(path),{recursive:true});fs.writeFileSync(path,bytes,{flag:'wx'});
  }
 }
 assert(!fs.lstatSync(dst).isSymbolicLink());
 const files=fs.readdirSync(dst,{recursive:true,withFileTypes:true});
 assert(files.every(x=>x.isDirectory()||x.isFile()));
 assert.equal(files.filter(x=>x.isFile()).length,generated.size);
 for(const [rel,bytes] of generated)assert(fs.readFileSync(join(dst,rel)).equals(bytes),rel);
 console.log(JSON.stringify({control,src,dst,sourceFiles:generated.size-1,diff,
  journal:proof.hashes.err,fixture:sha(data),test:sha(fixtureRust),deployed:false},null,2));
}
