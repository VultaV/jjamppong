// Isolate one experimentally retranslated compute pass. All other replacements
// must match the prior certified cone folder byte-for-byte, including sidecars.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readdirSync,mkdirSync} from 'node:fs';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {base,read,pathCheck,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {selected} from './lmb-zero.mjs';
const report=join(base,'reports/vram/lmb-zero');
const folder=join(base,'variants','lmb-zero-22');
const manifest=join(report,'pack-22.json');
const name='c89f7bd38af4f529.compute.dxil';
const digest='572417e4afac6ea9b8e2a31ef898ed99d17c7d88c3146256a315aa57ce99aaf3';
const readProof=i=>JSON.parse(read(join(report,'proof-'+i+'.json')));
export function proof(off,on){
 const ids=[...selected,'39f0e9aeb156a61c'];
 for(const [mode,list] of [off,on].entries()){
   assert.deepEqual(list.map(r=>r.id),ids);
   for(const r of list){
     assert(r.present===true&&r.mode===mode&&r.container.startsWith(r.id));
     for(const s of [r.container,r.rules,r.dxil])assert.match(s,/^[a-f0-9]{64}$/);
     assert(Number.isSafeInteger(r.bytes)&&r.bytes>32);
   }
 }
 const entries=off.map((a,i)=>{
   const b=on[i],target=selected.includes(a.id);
   assert.equal(a.container,b.container);
   assert.equal(a.stripped,b.stripped);
   assert.equal(a.rules!==b.rules,target);
   assert.equal(a.dxil!==b.dxil,target);
   if(!target)assert.equal(a.bytes,b.bytes);
   return {id:a.id,before:a.bytes,after:b.bytes,changed:target};
 });
 assert.equal(off[5].dxil,'02183b3dad3bbf93f054aab9fdae31b468071098599005de00ef27a0ab9ba03b');
 assert.equal(on[5].dxil,'d3fa317bdee1ef2548d15358a195cba517ff63c9b680a31bb6192b296f22bf0d');
 assert.equal(on[5].bytes,14132);
 return entries;
}
function prepare(create){
 const rows=proof(readProof(0),readProof(1));
 const {count}=verifyCone();
 const files=readdirSync(pathCheck(variant)).sort();
 assert.equal(files.length,count);
 assert(!files.some(n=>n.toLowerCase().startsWith('c89f7bd38af4f529')));
 const shader=read(join(report,name));
 assert.equal(sha(shader),digest);
 assert(shader.length===14132&&shader.readUInt32LE(24)===14132&&shader.subarray(0,4).toString()==='DXBC');
 if(create)mkdirSync(folder);
 const hashes={};
 for(const file of [...files,name]){
   const expected=file===name?shader:read(join(variant,file)),dest=join(folder,file);
   if(create)fresh(dest,expected);
   assert(read(dest).equals(expected),file);
   hashes[file]=sha(expected);
 }
 assert.deepEqual(readdirSync(pathCheck(folder)).sort(),Object.keys(hashes).sort());
 const body=Buffer.from(JSON.stringify({schema:1,arm:'pad-22',count,addition:name,rows,hashes},null,2)+'\n');
 if(create)fresh(manifest,body);
 assert(read(manifest).equals(body));
 return {folder,receipt:sha(body)};
}
export function zeroPackage(){return prepare(false)}
if(import.meta.main){
 assert(process.argv.length===3&&['make','verify'].includes(process.argv[2]));
 console.log(prepare(process.argv[2]==='make'));
}
