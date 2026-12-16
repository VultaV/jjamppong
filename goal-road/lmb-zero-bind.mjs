import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync,readdirSync} from 'node:fs';
import {base,read,pathCheck,fresh} from './vram-package.mjs';
import {zeroPackage} from './lmb-zero-pack.mjs';
import {sha} from './shadow-local.mjs';
const dir=join(base,'reports/vram/lmb-zero');
const folder=join(base,'variants','lmb-zero-23');
const manifest=join(dir,'pack-23.json');
const id='c89f7bd38af4f529.compute.';
export function bindings(text){
 const m=/^cbvs (\[.*?\]) srvs (\[.*?\]) tsrvs (\[.*?\]) tuavs (\[.*?\]) bundle 0 samplers \[\] packed false user_data \[UserData \{ index: 5, slot: 1, root: Table, dword: 0 \}, UserData \{ index: (\d+), slot: 0, root: Other\(267\), dword: 0 \}\] cbv \[129, 128\] srv \[129, 128, 131, 130\] uav \[\]$/.exec(text.trim());
 assert(m&&m[5]==='6','unrecognized ABI');
 const groups=m.slice(1,5).map(g=>JSON.parse(g.replaceAll('(','[').replaceAll(')',']')));
 assert.deepEqual(groups,[
   [[128,1,12],[129,1,13]],
   [[128,1,0,16],[129,0,4,16],[130,0,7,16],[131,1,1,84]],
   [[0,1,2,2],[1,1,6,2],[2,1,3,2],[3,0,18,2],[4,1,4,2],[5,1,5,2]],
   [[0,1,7,2],[1,1,8,2],[2,1,9,2],[3,1,11,2]]
 ]);
 const files=new Map();
 for(const [i,ext] of ['cbvs','srvs','tsrvs','tuavs'].entries()){
    const shift=i===1?'shift '+m[5]+'\n':'';
    const body=groups[i].map(row=>i<2?row.join(' '):row.slice(0,3).join(' ')+' tex2d').join('\n');
    files.set(id+ext,Buffer.from(shift+body+'\n'));
 }
 return files;
}
function prepare(create){
 const prior=zeroPackage();
 assert.equal(prior.receipt,'7cf98cc60871dfa89d7bdc323651dae173a7cc53d44cc31ac4bf88f278ffcef9');
 const data=read(join(dir,'bindings.txt'));
 const extra=bindings(data.toString());
 const abi=read(join(dir,'abi.txt')).toString().trim().split(/\r?\n/);
 assert.equal(abi[1],data.toString().trim());
 assert(/^half_views \[\] uint=false half_accesses=0 slots .* lds \[0, 0\]$/.test(abi[0]));
 const dirs=readdirSync(pathCheck(prior.folder)).sort();
 if(create)mkdirSync(folder);
 const hashes={};
 for(const file of [...dirs,...extra.keys()]){
   const expected=extra.get(file)??read(join(prior.folder,file)),dest=join(folder,file);
   if(create)fresh(dest,expected);
   assert(read(dest).equals(expected),file);
   hashes[file]=sha(expected);
 }
 assert.deepEqual(readdirSync(pathCheck(folder)).sort(),Object.keys(hashes).sort());
 const body=Buffer.from(JSON.stringify({schema:1,arm:'pad-23',prior:prior.receipt,abi,hashes},null,2)+'\n');
 if(create)fresh(manifest,body);
 assert(read(manifest).equals(body));
 return {folder,receipt:sha(body)};
}
export function boundPackage(){return prepare(false)}
if(import.meta.main){
 assert(process.argv.length===3&&['make','verify'].includes(process.argv[2]));
 console.log(prepare(process.argv[2]==='make'));
}
