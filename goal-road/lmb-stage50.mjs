// Offline-only D: source staging. No game package, executable deployment or launch arm.
import {join,dirname} from 'node:path';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {collectSource,sourceDigest,readSource,checkFolder} from './water-stage.mjs';
import {base} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
const origin='c84fdb8b117c170f48e986acd015ca84fd74331a0aa89e3bad30af29587b6c1b';
const src=join(base,'bench-lmb-refit46'),build=join('D:\\','Jjamppong-Builds','hold-50');
const dest=join(build,'source'),lab=join(base,'reports/vram/lmb-hold50');
const gpu='crates/larp-gpu/src/',mod=gpu+'heaps/release_delay.rs';
function change(text,key,after){
 const parts=text.split(key);assert.equal(parts.length,2,key);
 return parts.join(after);
}
export function stage(create){
 for(const d of [dirname(build),build,base,lab,import.meta.dirname])checkFolder(d);
 const inputs=collectSource(src);
 assert.equal(sourceDigest(inputs),origin);
 const host=gpu+'host.rs',heaps=gpu+'heaps.rs';
 let a=readSource(join(src,heaps)).toString(),b=readSource(join(src,host)).toString();
 a=change(a,'mod packing;','mod packing;\npub(crate) mod release_delay;');
 a=change(a,'    release(kind, released);\n}',[
  '    let released = if kind == Kind::CardTilesFixed {',
  '        released.and_then(release_delay::offer)',
  '    } else { released };',
  '    release(kind, released);','}'].join('\n'));
 b=change(b,'    sweepfree::bury(finished);','    sweepfree::bury(finished);\n    crate::heaps::release_delay::drain(finished);');
 b=change(b,'    crate::heaps::trim_idle_card_spare();','    crate::heaps::trim_idle_card_spare();\n    crate::heaps::release_delay::report();');
 const diff={[heaps]:Buffer.from(a),[host]:Buffer.from(b),[mod]:readSource(join(import.meta.dirname,'lmb-fixed-hold50.rs'))};
 const next=new Map(inputs);assert(!inputs.has(mod));
 for(const [rel,bytes] of Object.entries(diff))next.set(rel,sha(bytes));
 const result={origin,output:sourceDigest(next),count:next.size,changed:Object.keys(diff).map(path=>({path,before:inputs.get(path)??null,after:next.get(path)}))};
 const record=join(lab,'stage.json');
 if(create){
   mkdirSync(dest);
   for(const [rel,h] of next){
     const f=join(dest,rel),bytes=diff[rel]??readSource(join(src,rel));
     assert.equal(sha(bytes),h);
     mkdirSync(dirname(f),{recursive:true});checkFolder(dirname(f));
     writeFileSync(f,bytes,{flag:'wx'});
   }
   writeFileSync(record,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 }
 assert.deepEqual(collectSource(dest),next);
 assert.deepEqual(JSON.parse(readSource(record)),result);
 return result;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['stage','verify'].includes(op));
 console.log(JSON.stringify(stage(op==='stage')));
}

