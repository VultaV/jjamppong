// One shader, otherwise the same Cone inputs and sidecars as trial 29.
import assert from 'node:assert/strict';
import {mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
import {runTrial} from './lmb-wave8.mjs';
const folder=join(base,'variants/lmb-wave-33');
const record=join(base,'reports/vram/lmb-profile/pack-33.json');
const dir=join(base,'reports/vram/lmb-compare/passes-29-32/wave8');
const file='96ccb14ef981fd85.compute.dxil';
const before='d7c036663398cc2d890d7d87cb618006ae2762d3f50148b7dd0c4cc923721ba0';
const after='bea3dc421f22b9729131f46fc0fa3a79c640ceac04e6aa5bb2fc82829e048824';
function pack(create){
 const {count}=verifyCone();
 const proof=runTrial(false);
 assert.equal(proof.key,'compute.'+file.slice(0,16));
 const a=read(join(variant,file)),b=read(join(dir,'shadow.dxil'));
 assert.deepEqual([sha(a),sha(b),proof.local,proof.candidate.sha],[before,after,before,after]);
 const abi=interfaceParts(a);
 assert.deepEqual(interfaceParts(b),abi);
 assert.deepEqual(proof.model,{lanes:32,slots:4,vectors:1024,checks:98304});
 const files=readdirSync(pathCheck(variant)).sort();
 assert(files.length===count&&files.includes(file));
 if(create)mkdirSync(folder);
 const hashes={};
 for(const name of files){
   const want=name===file?b:read(join(variant,name)),f=join(folder,name);
   if(create)fresh(f,want);
   assert(read(f).equals(want),name);
   hashes[name]=sha(want);
 }
 assert.deepEqual(readdirSync(pathCheck(folder)).sort(),files);
 const data=JSON.stringify({schema:1,arm:'pad-33',proof:sha(read(join(dir,'review.json'))),pairs:[{file,before,after,abi}],hashes},null,2)+'\n';
 if(create)fresh(record,data);
 assert.equal(read(record).toString(),data);
 return {folder,receipt:sha(data)};
}
export function wavePackage(){return pack(false)}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['create','verify'].includes(op)&&!rest.length);
 console.log(pack(op==='create'));
}
