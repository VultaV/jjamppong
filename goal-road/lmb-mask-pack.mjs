// Shader replacements confined to the independent trial 37 folder.
import assert from 'node:assert/strict';
import {mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
import {probe} from './lmb-mask-probe.mjs';

const lab=join(base,'reports/vram/lmb-mask-cut');
const names=['b1eb5db361c10621.compute.dxil'];
const folder=join(base,'variants/lmb-mask-37');
const record=join(base,'reports/vram/lmb-profile/pack-37.json');
export function maskPack(create=false){
 const {count}=verifyCone();
 const proof=probe().provenance.hardware;
 const file=names[0];
 const a=read(join(lab,'before.dxil')),b=read(join(lab,'after.dxil'));
 assert.deepEqual(a,read(join(variant,file)));
 assert.equal(sha(a),'6ef6a2abfaaa9de4b3ab5044cc8d1fdc6829ebaee6ecfd4d8349aedd02a19bce');
 assert.equal(sha(b),'7c19b30faf2567c8eb221e66b22fd62b08feb422e88cb57eaa4856a7ba610168');
 assert.deepEqual(interfaceParts(a),interfaceParts(b));
 const pairs=[{file,before:sha(a),after:sha(b),abi:interfaceParts(a)}];
 const files=readdirSync(pathCheck(variant)).sort();
 assert(files.length===count&&names.every(n=>files.includes(n)));
 if(create)mkdirSync(folder);
 const hashes={};
 for(const name of files){
   const want=names.includes(name)?b:read(join(variant,name));
   const f=join(folder,name);
   if(create)fresh(f,want);
   assert(read(f).equals(want),name);
   hashes[name]=sha(want);
 }
 assert.deepEqual(readdirSync(pathCheck(folder)).sort(),files);
 const data=JSON.stringify({schema:1,arm:'pad-37',proof,pairs,hashes},null,2)+'\n';
 if(create)fresh(record,data);
 assert.equal(read(record).toString(),data);
 return {folder,receipt:sha(data)};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['create','verify'].includes(op));
 console.log(maskPack(op==='create'));
}
