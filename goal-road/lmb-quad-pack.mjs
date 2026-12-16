// Only the two final-gather programs differ. Sidecars and bindings are unchanged.
import assert from 'node:assert/strict';
import {mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {quad} from '../goal-cone-reuse/quad.mjs';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';

const tested=join(base,'reports/cone-reuse/quad');
const report=join(base,'reports/vram/lmb-profile');
const manifest=join(report,'pack-25.json');
const folder=join(base,'variants/lmb-quad-25');
const pins=Object.freeze({
 '2dc364df5d3278b8':'691b473ac86419e27bd8de31bbe4c140db6998edc344a27e8b4acaeba043f745',
 '940c2635dc1312f4':'8fe193cd950aa6e63b69bb98550ffbbff6225a00ebc8e3d40a5d9396a4d35bae',
});
export function interfaceParts(bytes){
 assert.equal(bytes.toString('ascii',0,4),'DXBC');
 assert.equal(bytes.readUInt32LE(24),bytes.length);
 const chunks={},n=bytes.readUInt32LE(28);
 assert(n>0&&n<32);
 for(let i=0;i<n;i++){
   const offset=bytes.readUInt32LE(32+4*i);
   const tag=bytes.toString('ascii',offset,offset+4);
   const end=offset+8+bytes.readUInt32LE(offset+4);
   assert(offset>=32+4*n&&end<=bytes.length&&!Object.hasOwn(chunks,tag));
   chunks[tag]=sha(bytes.subarray(offset,end));
 }
 for(const tag of ['PSV0','ISG1','OSG1','SFI0','DXIL'])assert(Object.hasOwn(chunks,tag),tag);
 const {DXIL,HASH,...bindings}=chunks;
 return bindings;
}
export function quadInputs(){
 const evidence=JSON.parse(read(join(tested,'result.json')));
 assert(evidence.gpu==='RX 9070 XT'&&evidence.mismatch===0&&evidence.guards===true);
 assert.equal(evidence.work.reduce((s,g)=>s+g.components,0),919980);
 const pairs=Object.entries(pins).map(([id,pin],i)=>{
   const file=id+'.compute.dxil',name=id+'.compute.hlsl';
   const old=read(join(variant,file)),candidate=read(join(tested,'test'+i+'.dxil'));
   const source=read(join(base,'reports/cone/fixed',name));
   assert(read(join(tested,'ref'+i+'.hlsl')).equals(source));
   const result=quad(name,source);
   assert(read(join(tested,'test'+i+'.hlsl')).equals(result));
   assert(old.equals(read(join(tested,'ref'+i+'.dxil'))));
   assert.equal(sha(candidate),pin);
   assert(!old.equals(candidate));
   const abi=interfaceParts(old);
   assert.deepEqual(interfaceParts(candidate),abi);
   return {file,before:sha(old),after:pin,source:sha(result),abi};
 });
 return pairs;
}
function prepare(create){
 const {count}=verifyCone(),pairs=quadInputs();
 const files=readdirSync(pathCheck(variant)).sort();
 assert.equal(files.length,count);
 assert(pairs.every(row=>files.includes(row.file)));
 const hashes={};
 if(create)mkdirSync(folder);
 for(const file of files){
    const i=pairs.findIndex(row=>row.file===file);
    const want=i<0?read(join(variant,file)):read(join(tested,'test'+i+'.dxil'));
    const to=join(folder,file);
    if(i>=0)assert.equal(sha(want),pairs[i].after);
    if(create)fresh(to,want);
    assert(read(to).equals(want),file);
    hashes[file]=sha(want);
 }
 assert.deepEqual(readdirSync(pathCheck(folder)).sort(),files);
 const data=JSON.stringify({schema:1,arm:'pad-25',pairs,hashes},null,2)+'\n';
 if(create)fresh(manifest,data);
 assert.equal(read(manifest).toString(),data);
 return {folder,receipt:sha(data)};
}
export function quadPackage(){return prepare(false)}
if(import.meta.main){
 const [op,...other]=process.argv.slice(2);
 assert(!other.length&&['make','verify','inspect'].includes(op));
 console.log(op==='inspect'?quadInputs():prepare(op==='make'));
}
