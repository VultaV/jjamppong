// Derive a separate test crate only. No instrumentation in the main source tree.
import {join,dirname} from 'node:path';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {collectSource,sourceDigest,readSource,checkFolder} from './water-stage.mjs';
import {base} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {stage} from './lmb-stage50.mjs';
const build=join('D:\\','Jjamppong-Builds','hold-50');
const src=join(build,'source'),dest=join(build,'probe'),lab=join(base,'reports/vram/lmb-hold50');
const mod='crates/larp-gpu/src/heaps/release_delay.rs';
export function probe(create){
 const original=stage(false).output,tree=collectSource(src);
 assert.equal(sourceDigest(tree),original);
 let s=readSource(join(src,mod)).toString();
 for(const [a,b,n] of [['crate::cardmem::rt_idle_slack()','test_slack()',1],
   ['crate::host::started()','8137u64',1],['crate::queue::presented()','TEST_FRAME.load(Relaxed)',2]]){
   const parts=s.split(a);assert.equal(parts.length,n+1);s=parts.join(b);
 }
 const out=Buffer.from(s+'\n'+readSource(join(import.meta.dirname,'lmb-hold50-probe.rs')).toString());
 tree.set(mod,sha(out));
 const result={original,output:sourceDigest(tree),testFile:mod,hash:sha(out),
   inputs:'Synthetic headroom/started/Present, injected done. Real allocation and return. No tile mapping or shader execution.'};
 const path=join(lab,'probe-stage.json');
 if(create){
   mkdirSync(dest);
   for(const [rel,h] of tree){
     const f=join(dest,rel),bytes=rel===mod?out:readSource(join(src,rel));
     assert.equal(sha(bytes),h);
     mkdirSync(dirname(f),{recursive:true});checkFolder(dirname(f));
     writeFileSync(f,bytes,{flag:'wx'});
   }
   writeFileSync(path,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 }
 assert.deepEqual(collectSource(dest),tree);
 assert.deepEqual(JSON.parse(readSource(path)),result);
 return result;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['stage','verify'].includes(op));
 console.log(JSON.stringify(probe(op==='stage')));
}

