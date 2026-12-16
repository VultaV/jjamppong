// Shader replacements confined to the independent trial 35 folder.
import assert from 'node:assert/strict';
import {mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {compileStudy,lab} from './lmb-bounded-shift.mjs';

const folder=join(base,'variants/lmb-shift-35');
const record=join(base,'reports/vram/lmb-profile/pack-35.json');
const names=['002e93a6cc2aa355','96ccb14ef981fd85','0e64f14fae060d04'].map(k=>k+'.compute.dxil');

export function shiftPack(create=false){
 const {count}=verifyCone();
 const {rows}=compileStudy(false);
 assert.deepEqual(rows.map(r=>r.bin),names);
 const pairs=rows.map(r=>{
   const {bin:file,before:a,after:b}=r;
   assert.deepEqual(read(join(variant,file)),read(join(lab,'before',file)));
   assert.equal(a.guards,118);assert.equal(b.guards,4);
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
 const data=JSON.stringify({schema:1,arm:'pad-35',proof:sha(read(join(lab,'study.json'))),pairs,hashes},null,2)+'\n';
 if(create)fresh(record,data);
 assert.equal(read(record).toString(),data);
 return {folder,receipt:sha(data)};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['create','verify'].includes(op));
 console.log(shiftPack(op==='create'));
}
