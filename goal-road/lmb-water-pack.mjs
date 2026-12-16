// One-file trial. Runtime selection is separate from offline parity.
import assert from 'node:assert/strict';
import {mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
import {proveWater} from './lmb-water-proof.mjs';
import {compileStudy,lab} from './lmb-water-compile.mjs';
const folder=join(base,'variants/lmb-water-31');
const receipt=join(base,'reports/vram/lmb-profile/pack-31.json');
const file='1aa247ed3653b616.compute.dxil';
const before='390ffec10220d516bfd2aa332ad335ef0f5f6582a26103cc7ea283abb41088c7';
const after='9d8fe3b32bdbcd6ac52ce0f5edd79911995c0109e173c26769ca79edaf6e1246';
function pack(create){
 const {count}=verifyCone();
 const proof=proveWater();
 assert.equal(proof.shader,file.slice(0,16));
 const {combinations,falseLocal,falseMain}=proof.synthetic;
 assert.deepEqual([combinations,falseLocal,falseMain],[67108864,1586131,3]);
 const evidence=JSON.stringify(proof,null,2)+'\n';
 const proofFile=join(lab,'proof.json');
 const row=compileStudy(false);
 assert.equal(row.bin,file);
 const a=read(join(variant,file)),b=read(join(lab,'after',file));
 assert.deepEqual([sha(a),sha(b),row.before.hash,row.after.hash],[before,after,before,after]);
 const abi=interfaceParts(a);
 assert.deepEqual(interfaceParts(b),abi);
 const files=readdirSync(pathCheck(variant)).sort();
 assert(files.length===count&&files.includes(file));
 if(create){mkdirSync(folder);fresh(proofFile,evidence)}
 assert.equal(read(proofFile).toString(),evidence);
 const hashes={};
 for(const name of files){
   const want=name===file?b:read(join(variant,name)),f=join(folder,name);
   if(create)fresh(f,want);
   assert(read(f).equals(want),name);
   hashes[name]=sha(want);
 }
 assert.deepEqual(readdirSync(pathCheck(folder)).sort(),files);
 const data=JSON.stringify({schema:1,arm:'pad-31',proof:sha(evidence),pairs:[{file,before,after,abi}],hashes},null,2)+'\n';
 if(create)fresh(receipt,data);
 assert.equal(read(receipt).toString(),data);
 return {folder,receipt:sha(data)};
}
export function waterPackage(){return pack(false)}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['create','verify'].includes(op)&&!rest.length);
 console.log(pack(op==='create'));
}

