// Shader replacements confined to the independent trial 38 folder.
import assert from 'node:assert/strict';
import {mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {compileStudy,lab} from './lmb-material-compile.mjs';

const folder=join(base,'variants/lmb-material-38');
const record=join(base,'reports/vram/lmb-profile/pack-38.json');
import {exercise} from './lmb-material-probe.mjs';
const names=['96ccb14ef981fd85','b0f711280e298008'].map(k=>k+'.compute.dxil');

export function materialPack(create=false){
 const {count}=verifyCone();
 exercise();
 const rows=compileStudy(false).rows.filter(r=>r.selected);
 assert.deepEqual(rows.map(r=>r.bin),names);
 const pairs=rows.map(r=>{
   const {bin:file,before:a,after:b}=r;
   assert.deepEqual(read(join(variant,file)),read(join(lab,'before',file)));
   assert.equal(a.nonMetadata,b.nonMetadata);
   assert.equal(a.rawLoads,b.rawLoads);assert(b.branches<a.branches);
   assert.equal(b.sha,file.startsWith('96cc')?'b84beb877e712b0446cc0ce54135fd707fc56527724e7196779c7bc8b1e2868f':'625532826faeafaaf3fa6972bfc6a9c7b959ff7e80c877d5986a8f8944cb0fdd');
   assert.deepEqual(a.abi,b.abi);assert.notEqual(a.sha,b.sha);
   return {file,before:a.sha,after:b.sha,abi:a.abi};
 });
 const files=readdirSync(pathCheck(variant)).sort();
 assert(files.length===count&&names.every(n=>files.includes(n)));
 if(create)mkdirSync(folder);
 const hashes={};
 for(const name of files){
   const want=names.includes(name)?read(join(lab,'after',name)):read(join(variant,name));
   const f=join(folder,name);
   if(create)fresh(f,want);
   assert(read(f).equals(want),name);
   hashes[name]=sha(want);
 }
 assert.deepEqual(readdirSync(pathCheck(folder)).sort(),files);
 const data=JSON.stringify({schema:1,arm:'pad-38',probe:sha(read(join(lab,'probe/result.json'))),proof:sha(read(join(lab,'study.json'))),pairs,hashes},null,2)+'\n';
 if(create)fresh(record,data);
 assert.equal(read(record).toString(),data);
 return {folder,receipt:sha(data)};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['create','verify'].includes(op));
 console.log(materialPack(op==='create'));
}
