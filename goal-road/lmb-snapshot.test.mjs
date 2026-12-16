import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {read,base} from './vram-package.mjs';
import {anchorSource} from './pilot-quality.mjs';
import {snapshotHost} from './lmb-snapshot.mjs';
import {stage} from './water-stage.mjs';

const gpu=join(base,'bench-lmb-anchor','crates/larp-gpu/src');
const src=read(join(gpu,'host.rs')).toString().replaceAll('\r\n','\n');
test('copy stage is isolated from the approved renderer and changes the host pair together',()=>{
 const s=stage(false,'snapshot-copy');
 assert.equal(s.origin,anchorSource);
 assert.equal(s.changed.length,3);
 assert.deepEqual(s.changed.map(r=>r.path.split('/').at(-1)).sort(),['barriers.rs','host.rs','wait_test_support.rs']);
 const out=snapshotHost(src);
 assert.throws(()=>snapshotHost(out));
 assert.throws(()=>snapshotHost(src.replace('            order_card_copy(','            other_copy(')));
 assert.equal((out.match(/snapshot_enabled\(\)/g)??[]).length,2);
});
test('regular and padded paths preserve all input validation, waits, copies and read tracking',()=>{
 const after=snapshotHost(src);
 for(const method of ['card_constants_at','card_srv_padded']){
   const block=s=>s.split('pub(crate) fn '+method+'(')[1].split('\n    }')[0];
   const original=block(src),changed=block(after);
   const restored=changed.replace(/            let scoped = crate::barriers::snapshot_enabled\(\);\n            let region = .*;\n/,'')
    .replace(/            if scoped \{\n +crate::barriers::snapshot_(?:before|after)\(.*\);\n            \} else \{\n([\s\S]*?)\n            \}/g,
      (_,legacy)=>legacy.replace(/^    /gm,''));
   assert.equal(restored,original);
   const sequence=['self.note_gpu_commands','snapshot_before','CopyBufferRegion(&buffer, at,','snapshot_after','c.readable = true','self.card_reads'];
   if(method==='card_srv_padded'){
     sequence.splice(3,0,'CopyBufferRegion(&buffer, at + copy_len');
     assert(changed.includes('let region = (copy_len > 0).then_some('));
   }
   let from=-1;
   for(const item of sequence){
     const position=changed.indexOf(item);
     assert(position>from,item);from=position;
   }
 }
});
