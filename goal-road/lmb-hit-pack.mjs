// Rejoin two copies of each shadow consumer, keeping both ray queries and all sidecars.
import assert from 'node:assert/strict';
import {mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {transform} from './lmb-hit-share.mjs';
import {lab} from './lmb-hit-compile.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
const folder=join(base,'variants/lmb-hit-26');
const receipt=join(base,'reports/vram/lmb-profile/pack-26.json');
const hashes26={
 '002e93a6cc2aa355':'46c9aa71ee5977afa45f616dc4272b19f55957c6ba862e15fe36b415a9f7692a',
 '96ccb14ef981fd85':'554746480e8d605af1a415225ef9c715ca251fb9a98f4471cd38c3104708e0c9'
};
export function hitInputs(){
 const {rows,shared}=JSON.parse(read(join(lab,'compiled.json')));
 assert.deepEqual(rows.map(r=>r.bin),Object.keys(hashes26).map(id=>id+'.compute.dxil'));
 return rows.map(({bin:file,name,before,after})=>{
   const id=file.slice(0,16),d=join(lab,id+'-after');
   assert.equal(name,id+'.compute.hlsl');
   assert.equal(sha(read(join(d,'trace_shadow_rays.hlsli'))),shared);
   assert.equal(shared,'a252e4c56546cc801889a74ae9b3ff28a84e5d46cf34670668764c5e7de66001');
   const source=transform(name,read(join(base,'bench-lmb-profile/shaders/replace',name)));
   assert(source.equals(read(join(d,name))));
   assert.equal(sha(source),after.source);
   const a=read(join(variant,file)),b=read(join(d,file));
   assert.equal(sha(a),before.hash);
   assert.equal(after.hash,hashes26[id]);
   assert.equal(sha(b),after.hash);
   const abi=interfaceParts(a);
   assert.deepEqual(interfaceParts(b),abi);
   const split=({'rawBufferLoad.i32':loads,...other})=>({loads,other});
   assert.deepEqual(split(before.sites).other,split(after.sites).other);
   assert.equal(split(before.sites).loads-split(after.sites).loads,22);
   assert.equal(before.sites.rayQuery_TraceRayInline,2);
   return {file,before:before.hash,after:after.hash,source:after.source,abi};
 });
}
function pack(create){
 const {count}=verifyCone(),pairs=hitInputs();
 const files=readdirSync(pathCheck(variant)).sort();
 assert.equal(files.length,count);
 assert(pairs.every(row=>files.includes(row.file)));
 if(create)mkdirSync(folder);
 const hashes={};
 for(const file of files){
   const row=pairs.find(p=>p.file===file);
   const want=row?read(join(lab,file.slice(0,16)+'-after',file)):read(join(variant,file));
   if(row)assert.equal(sha(want),row.after);
   const f=join(folder,file);
   if(create)fresh(f,want);
   assert(read(f).equals(want),file);
   hashes[file]=sha(want);
 }
 assert.deepEqual(readdirSync(pathCheck(folder)).sort(),files);
 const data=JSON.stringify({schema:1,arm:'pad-26',pairs,hashes},null,2)+'\n';
 if(create)fresh(receipt,data);
 assert.equal(read(receipt).toString(),data);
 return {folder,receipt:sha(data)};
}
export function hitPackage(){return pack(false)}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['make','verify'].includes(op));
 console.log(pack(op==='make'));
}
