import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {review,audit} from './lmb-c56-review.mjs';
const lab=join(base,'reports/vram/lmb-c56');
const lines=read(join(lab,'hardware.ndjson')).toString().trim().split(/\r?\n/).map(s=>JSON.parse(s));
const id=lines[0].luid;
test('C56 isolated hardware result binds both queues to the game adapter',()=>{
 const r=review();
 assert.deepEqual(JSON.parse(read(join(lab,'result.json'))),r);
 assert.equal(r.verifiedBytes,216*2**20);
 assert.equal(r.actualCopies,27648);
 assert.deepEqual([r.direct.fasterPairs,r.compute.fasterPairs],[8,2]);
 assert.deepEqual([r.direct.pairedSavedMedianUs,r.compute.pairedSavedMedianUs],[515.4,-30.2]);
 const warm=structuredClone(lines);
 for(const k of [1,2,19,20])warm[k].ticks=1;
 const changed=audit(warm,id);
 for(const q of ['direct','compute'])assert.deepEqual(changed[q].pairs,r[q].pairs);
});
test('reject partial result, other adapter, missing guards, wrong ABBA order or invalid clocks',()=>{
 assert.throws(()=>audit(lines.slice(0,-1),id));
 assert.throws(()=>audit(lines,'0'.repeat(16)));
 for(const patch of [{batched:true},{queue:'compute'},{barriers:896},{bytesVerified:4096},
    {round:3},{frequency:1},{ticks:0},{ticks:1.5}]){
    const edited=structuredClone(lines);Object.assign(edited[3],patch);
    assert.throws(()=>audit(edited,id));
 }
});
