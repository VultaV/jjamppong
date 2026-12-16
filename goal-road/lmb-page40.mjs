// Append diagnostics to one verified copy. No runtime / profile mutation.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sha} from './shadow-local.mjs';

export function page40(sourceText){
 assert.equal(sha(sourceText),'ea032fdcadf815555f19b1f0c5354700bbd98d9051491ba6ebf2eac675c9a711');
 const eol=sourceText.includes('\r\n')?'\r\n':'\n';
 let s=sourceText.replaceAll('\r\n','\n');
 function append(marker,text){
   assert.equal(s.split(marker).length,2,'missing or duplicated paging observer site');
   s=s.replace(marker,()=>marker+'\n'+text);
 }
 append('    waited: Vec<usize>,','    page40_ordinal: [u64; PAGE40_QUEUES],');
 append('        waited: Vec::new(),','        page40_ordinal: [0; PAGE40_QUEUES],');
 append('                e.waited.push(key);','                page40_record(key, &mut e.page40_ordinal);');
 const fragment=readFileSync(new URL('./lmb-page40.rs',import.meta.url),'utf8');
 return (s+'\n'+fragment.trimEnd().replaceAll('\r\n','\n')+'\n').replaceAll('\n',eol);
}
