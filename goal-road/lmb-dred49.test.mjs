import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {audit,matchLogs} from './lmb-dred49.mjs';

const log=n=>read(join(location('lmb-pad-'+n).run,'play.log.err')).toString();
const a=log(44),b=log(49);
test('only 44 has a direct list-to-marker link, despite matching ordered sequences',()=>{
 const {runs:[x,y],orderedCompute}=audit();
 assert.equal(orderedCompute.length,15);
 assert.equal(orderedCompute[7],'b58eb3ca6ee46427');
 assert.deepEqual([x.dredLine,x.generation,x.flight.line,x.marked.line],[870,37,689,2829]);
 assert.deepEqual([y.dredLine,y.generation,y.flight.line,y.flight.submission,y.flight.fence,y.flight.list],[741,45,2876,8143,8427,20]);
 assert.equal(x.marked.nextCompute,orderedCompute[7]);
 assert(x.linkedToDred&&!y.linkedToDred&&y.marked===null&&y.missed===2);
});
test('reject changed or ambiguous queue evidence and inconsistent DRED',()=>{
 const row=b.split(/\r?\n/)[2875];
 const swapped=row.replace('570f1473f4641b30','TEMP').replace('aab1b3c7248ee5de','570f1473f4641b30').replace('TEMP','aab1b3c7248ee5de');
 for(const bad of [b.replace(row,swapped),b+'\n'+row,b.replace(row,''),
   b.replace('command 23 of 48','command 24 of 48'),b.replace('command 21 (op 6 Dispatch)','command 21 (op 5 ExecuteIndirect)'),
   b.replace('gen=45 bytes=4194304 (heap)','gen=45 bytes=8388608 (heap)'),
   b.replace('wrapped=0 missed=2','wrapped=0 missed=0'),b.replace('blake3=462893e9970e7b6e','blake3=other')]){
   assert.notEqual(bad,b);
   assert.throws(()=>matchLogs(a,bad));
 }
 const changed=a.replace('command 23 (op 5 ExecuteIndirect): indirect [compute b58eb3ca6ee46427]','command 23 (op 5 ExecuteIndirect): no marker');
 assert.throws(()=>matchLogs(changed,b));
});
