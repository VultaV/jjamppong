// Read-only evidence for CS_TransmissionVolumetrics_GenerateTiles.
// node Jjamppong/goal-road/lmb-water-proof.mjs
// Only the fingerprints, decoded control flow and synthetic results leave this process.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {inflateRawSync,inflateSync} from 'node:zlib';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {blake3} from './remat-cache.mjs';
import {parseWater} from './water-log.mjs';

const hash='1aa247ed3653b6162b1fe8f365d5e865465de761cefa9ad39aee2cac8ca5063c';
const shader=hash.slice(0,16);
const source='shaders/replace/'+shader+'.compute.hlsl';
const sourceSha='0f9841e25a4a0225ab9e6bd6f9f26446c374c57ea1703af4cdc4194a72a03074';
const cache='play-lmb/tests/pad-21/cache/pipelines/created-shaders.bin';
const cacheSha='27c45422e2658dbc8824a032ef71fe285891aebc4730623930f473412506d150';
const codeSha='5d30ad55c0d3849a3b42047558d1877502bc337b8181935ea881abe81b0f85a9';
const archives=[
  ['larp-more-better-v0.5.1-source-09feacd','81b6fcc5f94ee8087fe0e34c314f3aa2c67ca264b1486194f63b7834ac14563f'],
  ['larp-more-better-v0.5.2-hotfix-experimental-source-42e1644','747b560abb3377b9ae70ffa96384dd291bc13441d41f7fe4ed6abf0d632c2640']
];
function pinned(path,digest){
  const bytes=read(join(base,path));
  assert.equal(sha(bytes),digest,path);
  return bytes;
}

// Both archived source distributions contain a single unencrypted DEFLATE
// local record for this name. No extraction to disk or recursive ZIP handling.
function sources(){
  const local=pinned('bench-lmb-profile/'+source,sourceSha);
  const hlsl=local.toString('utf8');
  assert(hlsl.includes('if (bits == 0u) return false;'));
  assert(hlsl.includes('if (w == 0u) return true;'));
  assert(hlsl.includes('((bits >> 12u) & 1u) != 0u && cell_word(cells, first + 13u) != 0u'));
  const matching=archives.map(([name,digest])=>{
    const zip=pinned('reports/vram/lmb-compare/'+name+'.zip',digest);
    const member=name+'/'+source, offset=zip.indexOf(member)-30;
    assert(offset>=0&&zip.readUInt32LE(offset)===0x04034b50);
    assert.equal(zip.readUInt16LE(offset+6),0);
    assert.equal(zip.readUInt16LE(offset+8),8);
    assert.equal(zip.readUInt16LE(offset+26),member.length);
    assert.equal(zip.readUInt32LE(offset+22),local.length);
    const start=offset+30+member.length+zip.readUInt16LE(offset+28);
    const data=inflateRawSync(zip.subarray(start,start+zip.readUInt32LE(offset+18)),{maxOutputLength:local.length});
    assert(data.equals(local),name);
    return {name,archiveSha256:digest};
  });
  return {file:source,sha256:sourceSha,matching};
}

// Follow the local dxbc.rs and native.rs layouts in the pinned trial-21
// stream. Check the record boundary, the container ID and the uncompressed
// compute code independently. A different capture is not a fallback source.
export function readWaterCode(){
  const raw=pinned(cache,cacheSha);
  assert.equal(raw.toString('ascii',0,8),'VICPSHD1');
  let at=8,records=0,container;
  while(at<raw.length){
    const n=raw.readUInt32LE(at);
    at+=4;
    assert(n>0&&n<=16<<20&&at+n<=raw.length);
    if(at===58567884)container=raw.subarray(at,at+n);
    at+=n;records++;
  }
  assert.equal(records,19046);
  assert.equal(container?.length,2952);
  assert.equal(container.readUInt32LE(24),container.length);
  assert.equal(blake3(container).toString('hex'),hash);
  const part=container.readUInt32LE(32+5*4);
  assert.equal(container.toString('ascii',part,part+4),'DXIL');
  const dx=container.subarray(part+8,part+8+container.readUInt32LE(part+4));
  assert.equal(dx.toString('ascii',24,28),'XDAT');
  const entry=36+12;
  assert.equal(dx.readUInt32LE(entry),13);
  const start=dx.readUInt32LE(entry+4);
  const blob=dx.subarray(start,start+dx.readUInt32LE(entry+8));
  assert.equal(blob.toString('ascii',0,4),'XBCH');
  assert.equal(blob.readBigUInt64LE(8),BigInt(blob.length-24));
  const unpacked=inflateSync(blob.subarray(24),{maxOutputLength:5133});
  assert.equal(blob.readBigUInt64LE(16),BigInt(unpacked.length));
  assert.equal(unpacked.toString('ascii',0,4),'FSSM');
  const payload=unpacked.subarray(16);
  const cs=Number(payload.readBigUInt64LE(0x60));
  assert.equal(payload.readUInt32LE(cs+20)&32,0); // console wave64
  const offset=Number(payload.readBigUInt64LE(cs));
  const code=payload.subarray(offset,offset+Number(payload.readBigUInt64LE(cs+8)));
  assert.equal(code.length,2112);
  assert.equal(sha(code),codeSha);
  return code;
}

// Narrow structural decoder using gfx10/mod.rs and gfx10/opcodes.rs. Offsets
// are relative to the compute program. V_CMPX updates EXEC per lane. A wave
// skip at S_CBRANCH_EXECZ must jump to the corresponding mask restoration.
export function checkWaterInstructions(code){
  assert(Buffer.isBuffer(code)&&code.length===2112);
  const word=at=>code.readUInt32LE(at);
  const expect=(at,w)=>assert.equal(word(at),w,'GFX10 offset 0x'+at.toString(16));
  const skip=(at,to)=>{
    assert.equal(word(at)>>>16,0xbf88);
    assert.equal(at+4+4*code.readInt16LE(at),to);
  };
  const reg3=at=>[0,9,18].map(n=>(word(at+4)>>>n)&511);
  // The index i is scaled to 5i and then 8i+5i. Both the header and
  // conditional words are buffer_load_format_x using the same view.
  expect(0x298,0x7e140280); // lit = 0
  expect(0x29c,0xbe80047e); // save EXEC
  expect(0x2a0,0xd7460009);assert.deepEqual(reg3(0x2a0),[264,130,264]);
  expect(0x2a8,0xd7460008);assert.deepEqual(reg3(0x2a8),[264,131,265]);
  expect(0x2b0,0xe0002000);expect(0x2b4,0x800a0908);
  expect(0x2bc,0x7daa1280); // v_cmpx_ne_u32 0, v9
  skip(0x2c0,0x670);
  const exits=[];
  for(let bit=0;bit<12;bit++){
    const cmp=0x308+bit*0x48;
    const pair=[14,16,18,20,22,24,26,44,46,48,50,52][bit];
    if(bit===0)expect(cmp-64,0x36141281); // mask low bit
    else {
      expect(cmp-64,0x2c141280+bit); // header >> bit
      expect(cmp-52,0x36141481);
    }
    expect(cmp-60,0x7e160280); // v11 = 0 before a potentially suppressed load
    expect(cmp-56,0xbe80047e+pair*65536);
    const select=cmp-(bit===0?52:48);
    expect(select,0x7da41481); // restrict EXEC to set bit
    skip(select+4,cmp-16);
    expect(cmp-40,0x4a141081+bit); // first + 1 + bit
    expect(cmp-28,0xe0002000);expect(cmp-24,0x800a0b0a);
    expect(cmp-16,0xbefe0400+pair); // restore mask before testing word
    expect(cmp-12,0x7e140281); // tentative lit = 1
    expect(cmp-4,0xbf8c3f70); // wait for loads
    expect(cmp,0x7da41680); // v_cmpx_eq_u32 0, v11. ONLY zero lanes continue.
    skip(cmp+4,0x670);
    exits.push('0x'+cmp.toString(16));
  }
  // Bit 12 is special. Keep the 13th read even though it aliases the
  // following record's header. Its actual validity at the last slice is unknown.
  expect(0x628,0x2c12128c);expect(0x62c,0xbeb6047e);
  expect(0x630,0x36141281);expect(0x634,0x7e120280);
  expect(0x638,0x7da41481);skip(0x63c,0x658);
  expect(0x640,0x4a10108d);
  expect(0x64c,0xe0002000);expect(0x650,0x800a0908);
  expect(0x658,0xbefe0436);expect(0x65c,0xbf8c3f70);
  expect(0x660,0x7d8a1280); // VCC = (v9 != 0)
  expect(0x664,0xd501000a);assert.deepEqual(reg3(0x664),[128,129,106]); // v10 = VCC ? 1 : 0
  expect(0x670,0xbefe0400); // rejoin early exits with v10 still set
  expect(0x678,0x7d8a1480); // v10 != 0 ends slice search
  expect(0x6a0,0x7da41480);skip(0x6a4,0x704); // v10 == 0 uses main counter
  expect(0x6dc,0xe0c84000);expect(0x704,0x8afe7e00); // complement for local lights
  expect(0x740,0xe0c84020);
  assert.equal(sha(code),codeSha,'unverified instruction stream');
  return {containerBlake3:hash,codeSha256:codeSha,cache,cacheSha256:cacheSha,
    containerOffset:58567884,containerBytes:2952,codeBytes:code.length,consoleWave:64,
    wordZeroContinuesAt:exits,finalNonzeroTest:'0x660',rejoin:'0x670',
    counterByteOffset:{main:0,local:32},strideElements:13,lastWordOffset:13};
}

// The second mask records which words (first+i+1) are nonzero, independent
// of the header. Model lane termination rather than testing a wave-wide OR.
export function waterVector(header,nonzero){
  assert(Number.isInteger(header)&&header>=0&&header<=0xffffffff);
  assert(Number.isInteger(nonzero)&&nonzero>=0&&nonzero<=0x1fff);
  let original=false,shipped=false,firstHit=null;
  if(header!==0){
    for(let bit=0;bit<=12;bit++){
      const loaded=((header>>>bit)&1)!==0&&((nonzero>>>bit)&1)!==0;
      original=true;
      if(loaded){firstHit=bit;break}
      if(bit===12)original=false;
    }
    for(let bit=0;bit<12;bit++){
      const word=(header>>>bit)&1?(nonzero>>>bit)&1:0;
      if(word===0){shipped=true;break}
    }
    if(!shipped)shipped=!!(header&nonzero&4096);
  }
  const corrected=!!(header&nonzero&8191);
  assert.equal(original,corrected);
  return {header,nonzero,firstHit,original,shipped,corrected};
}

function synthetic(){
  // Group pairs by the exact intersection of both masks. For each zero
  // bit there are three possibilities (00,01,10), and one for a set bit.
  // At intersection zero, 8192 pairs have header zero and return early.
  let combinations=0,falseLocal=0,falseMain=0,matchedHeadersWrong=0;
  for(let mask=0;mask<=8191;mask++){
    let weight=1;
    for(let i=0;i<13;i++)if(!(mask&(1<<i)))weight*=3;
    combinations+=weight;
    const pair=waterVector(mask,mask);
    if(pair.original!==pair.shipped)matchedHeadersWrong++;
    if(mask===0){
      assert(!pair.shipped&&waterVector(1,0).shipped);
      falseLocal+=weight-8192;
    }else if(pair.original!==pair.shipped)falseMain+=weight;
  }
  assert.equal(combinations,2**26);
  return {combinations,falseLocal,falseMain,matchedHeaders:8192,matchedHeadersWrong,
    vectors:[[0,8191],[1,0],[1,1],[2,1],[2048,2048],[4095,4095],[4096,0],[4096,4096],[8191,8191]]
      .map(([h,w])=>waterVector(h,w))};
}

function observed(name,digest){
  const raw=pinned('play-lmb/logs/'+name+'/play.log.err',digest).toString();
  const {records,byShader}=parseWater(raw);
  const list=records.filter(r=>r.shader===shader);
  assert.equal(list.length,1);
  const {variant,kind,gx,gy,gz,commands}=list[0];
  assert(variant==='replacement'&&kind==='direct'&&commands>0);
  return {run:name,logSha256:digest,variant,groups:[gx,gy,gz],commands,
    mainIndirect:byShader['5dc3b25986622949'].indirect,
    localIndirect:byShader['6f225b641c5b0708'].indirect};
}

export function proveWater(){
  return {schema:1,shader,primary:checkWaterInstructions(readWaterCode()),sources:sources(),
    synthetic:synthetic(),observations:[
      observed('2026-12-15T18-59-33-699Z-4k30-lmb-pad-19','c2f0402deaf73664d68d97d1086c6740f39d36643b8ebf9c96b3cb8970def977'),
      observed('2026-12-15T19-29-16-698Z-4k60-lmb-pad-21','095ea01932fb60d1db9d0d4747c3f66039738799b912675baa7b5941eb0b9b71')
    ],scope:'CPU recordings and synthetic 13-bit mask pairs only. No measured mismatch rate, GPU list contents, screenshot attribution, image quality or performance result.'};
}
if(import.meta.main){
  assert.equal(process.argv.length,2);
  console.log(JSON.stringify(proveWater(),null,2));
}
