import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {priorAudit} from './warm.mjs';
test('Reuse of audited BLAKE3 inventory binds paths, payload hash, counts and exact receipt',()=>{
 const b=readFileSync(new URL('../reports/vram/lmb-pilot/warm-pad-3.json',import.meta.url));
 const next={...JSON.parse(b),mode:'lmb-pad-4'};
 assert.equal(priorAudit(b,next).verifiedInventory,next.sha256);
 for(const changed of [{prior:'other'},{sha256:'0'.repeat(64)},{snapshotSha256:'x'},{stats:{}}])
   assert.throws(()=>priorAudit(b,{...next,...changed}));
 assert.throws(()=>priorAudit(Buffer.concat([b,Buffer.from(' ')]),next));
});
