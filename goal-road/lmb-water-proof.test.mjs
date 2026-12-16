import assert from 'node:assert/strict';
import test from 'node:test';
import {checkWaterInstructions,proveWater,readWaterCode,waterVector} from './lmb-water-proof.mjs';

test('trial 21 instruction evidence, source distributions and live CPU observations agree',()=>{
  const report=proveWater();
  assert.deepEqual(JSON.parse(JSON.stringify(report)),report);
  assert.equal(report.shader,'1aa247ed3653b616');
  assert.equal(report.primary.containerBlake3.slice(0,16),report.shader);
  assert.equal(report.primary.wordZeroContinuesAt.length,12);
  assert.equal(report.primary.wordZeroContinuesAt[0],'0x308');
  assert.equal(report.primary.wordZeroContinuesAt.at(-1),'0x620');
  assert.equal(report.primary.strideElements,report.primary.lastWordOffset);
  assert.deepEqual(report.primary.counterByteOffset,{main:0,local:32});
  assert.equal(report.sources.matching.length,2);
  assert.deepEqual(report.observations.map(o=>[o.groups,o.commands,o.mainIndirect,o.localIndirect]),[
    [[30,17,1],3086,3086,3086],[[20,12,1],4387,4387,4387]
  ]);
  // Independent enumeration with the two closed forms. No assumptions about
  // which headers, or bit 12 reads, are actually present in the game.
  let falseLocal=0,falseMain=0,matchedHeadersWrong=0;
  for(let header=0;header<8192;header++){
    for(let nonzero=0;nonzero<8192;nonzero++){
      const present=header&nonzero;
      const orig=present!==0;
      const old=header!==0&&present!==4095;
      if(orig!==old){
        if(header===nonzero)matchedHeadersWrong++;
        if(old)falseLocal++;
        else falseMain++;
      }
    }
  }
  const s=report.synthetic;
  assert.equal(s.combinations,67108864);
  assert.deepEqual([falseLocal,falseMain,matchedHeadersWrong],[1586131,3,1]);
  assert.deepEqual([s.falseLocal,s.falseMain,s.matchedHeadersWrong],[falseLocal,falseMain,matchedHeadersWrong]);
});

test('lane exits on every set bit with a populated word, including the final alias',()=>{
  for(let bit=0;bit<=12;bit++){
    const mask=1<<bit;
    assert.equal(waterVector(8191,mask).firstHit,bit);
    assert.equal(waterVector(mask,8191).firstHit,bit);
    const missing=waterVector(mask,8191^mask);
    assert.equal(missing.firstHit,null);
    assert.equal(missing.original,false);
    assert.equal(missing.shipped,true);
    assert.equal(missing.corrected,false);
  }
  assert.equal(waterVector(0,8191).shipped,false);
  assert.equal(waterVector(4095,4095).shipped,false);
  assert.equal(waterVector(4095,4095).original,true);
  assert.equal(waterVector(8191,8191).shipped,true);
  assert.equal(waterVector(0x80000000,8191).original,false);
});

test('rejects ill-formed synthetic input and instruction mutations in memory',()=>{
  for(const args of [[0,-1],[0,8192],[0,0.5],[-1,1],[2**32,0],['0',0]])
    assert.throws(()=>waterVector(...args));
  const code=readWaterCode();
  for(const at of [0x2bc,0x308,0x30c,0x3e0,0x620,0x640,0x664,0x670,0x740,0x7a4]){
    const copy=Buffer.from(code);
    copy[at]^=1;
    assert.throws(()=>checkWaterInstructions(copy),at.toString(16));
  }
  assert.throws(()=>checkWaterInstructions(code.subarray(1)));
});
