import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditLayouts,driverPair,layoutMatches} from './lmb-dx-layout.mjs';
import {blake3} from './remat-cache.mjs';
import {key} from './rdna.mjs';

const program=Buffer.alloc(128,1),layouts={first:Buffer.alloc(40,2),second:Buffer.alloc(40,3)};
const id='39f0e9aeb156a61c';
function fixture(){
  const b=Buffer.concat([Buffer.from('VICBLOB1'),Buffer.alloc(24),Buffer.from('abc')]);
  b.writeBigUInt64LE(3n,8);
  blake3(b.subarray(32)).copy(b,16,0,16);
  return b;
}
test('a witness requires the precise layout and bytecode pair',()=>{
  const wanted=key(layouts.second,program),lookup=k=>k===wanted?fixture():null;
  const matches=layoutMatches(layouts,program,lookup);
  assert.equal(matches.length,1);
  assert.equal(matches[0].kind,'second');
  assert.equal(matches[0].pso,wanted);
  assert.deepEqual(layoutMatches(layouts,Buffer.alloc(128,2),lookup),[]);
  assert.deepEqual(layoutMatches({first:layouts.first},program,lookup),[]);
});
test('multiple layouts stay ambiguous, and a bad second cache entry is not silently ignored',()=>{
  assert.equal(layoutMatches(layouts,program,fixture).length,2);
  const bad=fixture();
  bad[32]^=1;
  const k2=key(layouts.second,program);
  assert.throws(()=>layoutMatches(layouts,program,k=>k===k2?bad:fixture()));
  assert.throws(()=>layoutMatches(layouts,program,()=>undefined));
});
test('the driver path rejects unknown and retired inputs before using the helper',()=>{
  const pair=(shader,mode)=>driverPair(shader,mode,null,null);
  assert.throws(()=>pair('__proto__','standard'),/unrecognized shader/);
  assert.throws(()=>pair('6697dff15287e544','standard'),/retired shader/);
  for(const mode of ['auto','constructor','missing'])assert.throws(()=>pair(id,mode),/unrecognized profile/);
  assert.throws(()=>pair(id,'balanced_sink_remat'),/wrong DXIL length/);
  assert.throws(()=>driverPair(id,'balanced_sink_remat',Buffer.alloc(110036),null),/wrong DXIL digest/);
});
// Opt into the pinned Windows cache + serialization check. It does not
// compile a candidate, open a D3D12 device or submit a command list.
if(process.env.JJAM_LMB_LAYOUT_AUDIT==='1'){
  test('trial 21 has one exact layout match among 88 verified controls and four signatures',()=>{
    const r=auditLayouts();
    assert.equal(Object.keys(r.signatures).length,4);
    assert.deepEqual([r.total,r.unique,r.unmatched,r.ambiguous],[88,1,87,0]);
    assert.equal(new Set(r.rows.map(row=>row.id)).size,88);
    const [hit]=r.rows.filter(row=>row.matches.length);
    assert.equal(hit.id,id);
    assert.equal(hit.sha256,'1b40b1d6a7d45f9bc0d5cd142c23517c73268bd9def0eef95f7fb8163821ca2b');
    assert.deepEqual(hit.matches,[{
      kind:'light',pso:'0d0cad8a713d8f6add283b4dbadb5fc6',root:r.signatures.light,
      blob:{size:986,sha256:'526f018aa57c42f95c47972f962458ec790940ce3214c63c605babed49bcd5fb'}
    }]);
  });
}
