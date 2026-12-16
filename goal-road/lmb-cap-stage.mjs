// Offline compilation and verification only. No play directory or user settings.
import assert from 'node:assert/strict';
import {join,dirname} from 'node:path';
import {mkdirSync,lstatSync,readdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {stage} from './water-stage.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {localCap} from './lmb-local-cap.mjs';
import {presentKind} from './lmb-present-kind.mjs';

const src=join(base,'bench-lmb-flight');
const report=join(base,'reports/vram/lmb-flight');
const parent='D:\\Jjamppong-Builds';
const digest=m=>sha(JSON.stringify([...m].sort(([a],[b])=>a<b?-1:a>b?1:0)));
function dir(d){
 const s=lstatSync(d);
 assert(!s.isSymbolicLink()&&s.isDirectory()&&realpathSync.native(d)===d,d);
}
function inventory(d,prefix='',map=new Map()){
 dir(d);
 for(const e of readdirSync(d,{withFileTypes:true})){
   const full=join(d,e.name);
   assert(!e.isSymbolicLink()&&realpathSync.native(full)===full);
   if(!prefix&&e.name==='target'){dir(full);continue;}
   const path=prefix+e.name;
   if(e.isDirectory())inventory(full,path+'/',map);
   else {assert(e.isFile()&&lstatSync(full).nlink===1);map.set(path,sha(readFileSync(full)));}
 }
 return map;
}
export function prepare(kind,write=false){
 assert(['local','present'].includes(kind));
 dir(parent);
 const root=join(parent,'lmb-'+kind+'-40');
 const dest=join(root,'source');
 const doc=join(report,kind+'-stage.json');
 const ref=stage(false,'flight'),input=inventory(src);
 assert.equal(digest(input),ref.output);
 const file=kind==='local'?'crates/larp-hle/src/settings.rs':'crates/larp-gpu/src/host.rs';
 const transform=kind==='local'?localCap:presentKind;
 const replacement=Buffer.from(transform(read(join(src,file)).toString()));
 const expected=new Map(input);
 expected.set(file,sha(replacement));
 assert.notEqual(input.get(file),expected.get(file));
 const result={kind,source:dest,origin:ref.output,output:digest(expected),count:expected.size,
   change:{file,before:input.get(file),after:expected.get(file)},deployment:false};
 if(write){
   mkdirSync(root);dir(root);mkdirSync(dest);dir(dest);
   for(const [rel,hash] of expected){
     const target=join(dest,rel),bytes=rel===file?replacement:read(join(src,rel));
     assert.equal(sha(bytes),hash);
     mkdirSync(dirname(target),{recursive:true});dir(dirname(target));
     writeFileSync(target,bytes,{flag:'wx'});
   }
 }
 dir(root);assert.deepEqual(inventory(dest),expected);
 if(write)fresh(doc,JSON.stringify(result,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(doc)),result);
 return result;
}
if(import.meta.main){
 const [op,kind,...rest]=process.argv.slice(2);
 assert(['stage','verify'].includes(op)&&!rest.length);
 console.log(prepare(kind,op==='stage'));
}
