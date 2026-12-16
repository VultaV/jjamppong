// Read-only Native 2 comparison. No process enumeration, cache writes, or game files.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {openSync,closeSync,readSync,fstatSync,lstatSync,readdirSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {card,remat,probe,profile} from './native-modes.mjs';
import {nativeBuild} from './native-builds.mjs';

const root=resolve(import.meta.dirname,'..');
const snapshot='c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9';
const seed={
  prior:'play-amd11/logs/2026-12-15T02-35-15-885Z-4k30-cone',
  stats:{shaders:{bytes:632586570,entries:19177},'pipelines/blobs':{bytes:73440238,entries:74483}},
  sha256:'f5b2ce6303c0a7bf50b385f69669e4cbf2699e94bdbc6cf96bf6ddbb8a2d9bd0',
  snapshotSha256:snapshot,blake3Checked:true
};
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex64=/^[0-9a-f]{64}$/;
const limit=32*1024*1024;

// VSH5 uses BLAKE3(key bytes || body), unkeyed, first 32 bytes. Standalone,
// bounded one-shot implementation for new entries and their matched originals.
const iv=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
const perm=[2,6,3,10,7,0,4,13,1,11,12,5,9,14,15,8];
const ror=(x,n)=>(x>>>n)|(x<<(32-n));
function compress(cv,block,index,flags){
  const v=new Uint32Array([...cv,...iv.slice(0,4),index,0,block.length,flags]);
  const padded=Buffer.alloc(64);block.copy(padded);
  let m=Array.from({length:16},(_,i)=>padded.readUInt32LE(4*i));
  function mix(a,b,c,d,x,y){
    v[a]+=v[b]+x;v[d]=ror(v[d]^v[a],16);v[c]+=v[d];v[b]=ror(v[b]^v[c],12);
    v[a]+=v[b]+y;v[d]=ror(v[d]^v[a],8);v[c]+=v[d];v[b]=ror(v[b]^v[c],7);
  }
  for(let round=0;round<7;round++){
    for(let i=0;i<4;i++)mix(i,4+i,8+i,12+i,m[2*i],m[2*i+1]);
    for(let i=0;i<4;i++)mix(i,4+(i+1)%4,8+(i+2)%4,12+(i+3)%4,m[8+2*i],m[9+2*i]);
    m=perm.map(j=>m[j]);
  }
  return Array.from({length:8},(_,i)=>(v[i]^v[i+8])>>>0);
}
function words(cv){
  const b=Buffer.alloc(32);cv.forEach((w,i)=>b.writeUInt32LE(w,i*4));return b;
}
export function blake3(data){
  assert(Buffer.isBuffer(data)&&data.length<=limit);
  function tree(bytes,start,rootFlag){
    if(bytes.length<=1024){
      let cv=iv;
      for(let offset=0;;offset+=64){
        const last=offset+64>=bytes.length;
        cv=compress(cv,bytes.subarray(offset,offset+64),start,(offset?0:1)|(last?2|rootFlag:0));
        if(last)return words(cv);
      }
    }
    let cut=1024;
    while(2*cut<bytes.length)cut*=2;
    const children=[tree(bytes.subarray(0,cut),start,0),tree(bytes.subarray(cut),start+cut/1024,0)];
    return words(compress(iv,Buffer.concat(children),0,4|rootFlag));
  }
  return tree(data,0,8);
}

// larp-shader/src/emit/{container,shader}.rs. Compare LLVM bitcode too,
// so changes to the outer DXBC headers alone cannot qualify as a code change.
function bitcode(dxbc){
  const u=i=>dxbc.readUInt32LE(i);
  assert(dxbc.length>=36&&dxbc.toString('latin1',0,4)==='DXBC'&&u(24)===dxbc.length,'bad DXBC');
  const count=u(28);let end=32+4*count,bc;
  assert(count>0&&end<=dxbc.length);
  for(let i=0;i<count;i++){
    const start=u(32+4*i);
    assert(start===end&&start+8<=dxbc.length,'bad chunk offset');
    const n=u(start+4),at=start+8;
    end=at+n;assert(end<=dxbc.length,'truncated DXBC');
    if(dxbc.toString('latin1',start,start+4)!=='DXIL')continue;
    assert(!bc&&n>=28&&u(at)>>>16===5&&u(at+4)*4===n,'bad compute chunk');
    assert(dxbc.toString('latin1',at+8,at+12)==='DXIL');
    const offset=at+8+u(at+16),length=u(at+20);
    assert(offset>=at+24&&length>=4&&offset+length===end&&u(offset)===0xdec04342,'bad LLVM bitcode');
    bc=dxbc.subarray(offset,end);
  }
  assert(end===dxbc.length&&bc,'missing DXIL');
  return bc;
}

// Match all serialized bytes after DXIL, including the optional UINT view.
// This is stricter than just matching counts or shader resource slots.
function metadata(b){
  let i=0;
  function word(){assert(i+4<=b.length,'short VSH5 metadata');i+=4;return b.readUInt32LE(i-4)}
  function list(stride){
    const n=word();i+=n*stride;assert(i<=b.length,'VSH5 list overrun');
  }
  for(const stride of [16,16,40,1,1,1,20,8])list(stride);
  word();word();word(); // half accesses, two LDS counters
  for(const stride of [16,8,12,16,16])list(stride);
  assert(word()<256);list(16);list(16);assert(word()<=1&&word()<256);
  if(i!==b.length){
    assert(b.toString('latin1',i,i+4)==='UINT');i+=4;
    assert(word()<256&&[8,24].includes(word()));
  }
  assert.equal(i,b.length);
  return sha(b);
}
function decode(key,b,verify){
  assert(hex64.test(key)&&Buffer.isBuffer(b)&&b.length>48&&b.length<=limit);
  assert.equal(b.toString('latin1',0,4),'VSH5');
  if(verify){
    const hash=blake3(Buffer.concat([Buffer.from(key,'hex'),b.subarray(0,-32)]));
    assert(hash.equals(b.subarray(-32)),'VSH5 key/body checksum mismatch');
  }
  const stage=b.readUInt32LE(4),dxilBytes=b.readUInt32LE(8),end=12+dxilBytes;
  assert(stage<8&&dxilBytes>=36&&end<=b.length-32,'invalid VSH5 size or stage');
  const dxil=b.subarray(12,end);
  assert(dxil.toString('latin1',0,4)==='DXBC'&&dxil.readUInt32LE(24)===dxilBytes);
  const out={key,stage,dxilBytes,dxilSha256:sha(dxil),metadataSha256:metadata(b.subarray(end,-32))};
  if(stage===7)out.bitcodeSha256=sha(bitcode(dxil));
  return out;
}
export function parseVsh5(key,b){return decode(key,b,true)}

export function startup(prefix){
  assert(Buffer.isBuffer(prefix));
  const text=prefix.toString('latin1');
  let line,end;
  for(const row of text.matchAll(/[^\n]*\n/g)){
    const clean=row[0].replace(/\x1b\[[0-9;]*m/g,'');
    if(clean.includes('pipelines: startup cache reuse')&&clean.includes('checkpoint="startup"')){
      line=clean;end=row.index+row[0].length-1;break;
    }
  }
  if(!line)return null;
  const read=key=>{
    const m=[...line.matchAll(new RegExp('(?:^|\\s)'+key+'=(\\d+)(?=\\s|$)','g'))];
    assert.equal(m.length,1,'missing or duplicate '+key);
    const n=Number(m[0][1]);assert(Number.isSafeInteger(n));return n;
  };
  return {prefixBytes:end+1,prefixSha256:sha(prefix.subarray(0,end+1)),
    shader_hits:read('shader_hits'),shader_misses:read('shader_misses'),
    shader_store_failures:read('shader_store_failures')};
}

// Pure comparison on a fixed set of VSH5 files. Each source exposes {keys, read}.
export function compareCaches(prior,a,b){
  const sets=[prior,a,b].map(({keys})=>{
    const set=new Set(keys);
    assert(set.size&&set.size===keys.length&&keys.every(k=>hex64.test(k)),'invalid or duplicate keys');
    return set;
  });
  const [base,A,B]=sets;
  for(const k of base)assert(A.has(k)&&B.has(k),'missing seed key');
  const extras=set=>[...set].filter(k=>!base.has(k)).sort();
  const extraA=extras(A),extraB=extras(B);
  const shared=extraA.filter(k=>B.has(k)),sharedMetadata=new Map();
  for(const key of shared){
    const x=a.read(key),item=parseVsh5(key,x);
    assert(x.equals(b.read(key)),'shared key collision');
    if(item.stage===7)sharedMetadata.set(item.metadataSha256,(sharedMetadata.get(item.metadataSha256)??0)+1);
  }
  const uniqueA=extraA.filter(k=>!B.has(k)).map(k=>parseVsh5(k,a.read(k)));
  const uniqueB=extraB.filter(k=>!A.has(k)).map(k=>parseVsh5(k,b.read(k)));
  const candidates=new Map(uniqueB.filter(x=>x.stage===7).map(x=>[x.metadataSha256,[]]));
  let seedBytes=0;
  for(const key of base){
    const body=prior.read(key);
    seedBytes+=body.length;
    // Full seed integrity was checked by warm.mjs at creation. Recheck
    // checksums of matches and non-seed files, without hashing gigabytes in JS.
    let info;
    try{info=decode(key,body,false)}
    catch(error){throw new Error('unexpected seed entry '+key,{cause:error})}
    if(info.stage!==7||!candidates.has(info.metadataSha256))continue;
    parseVsh5(key,body);
    assert(body.equals(a.read(key))&&body.equals(b.read(key)),'seed candidate mutated');
    candidates.get(info.metadataSha256).push(info);
  }
  const compute=uniqueB.filter(x=>x.stage===7).map(entry=>{
    const matches=candidates.get(entry.metadataSha256);
    const seedCandidate=matches.length===1?matches[0]:null;
    return {entry,seedMatches:matches.length,sharedMatches:sharedMetadata.get(entry.metadataSha256)??0,seedCandidate,
      dxilChanged:seedCandidate?entry.dxilSha256!==seedCandidate.dxilSha256:null,
      bitcodeChanged:seedCandidate?entry.bitcodeSha256!==seedCandidate.bitcodeSha256:null};
  });
  return {seedEntries:base.size,seedBytes,cardEntries:A.size,rematEntries:B.size,
    sharedAdditions:shared,cardOnly:uniqueA,rematOnly:uniqueB,compute};
}

export function evidence(delta,a,b){
  const misses=b.shader_misses-a.shader_misses;
  const isolated=delta.cardOnly.length===0&&delta.rematOnly.length===1&&delta.compute.length===1;
  const unique=isolated&&delta.compute[0].seedMatches===1&&delta.compute[0].sharedMatches===0;
  const clean=misses===1&&a.shader_store_failures===0&&b.shader_store_failures===0;
  return {probe,requestedProfile:profile,startup:{card:a,remat:b,missDelta:misses},
    delta,isolated,unique,consistentWithChangedCode:unique&&clean&&delta.compute[0].bitcodeChanged,
    directMappingConfirmed:false,
    limitations:[
      '시작 시점 미스는 전체 번역 횟수이며 캐시 파일 수와 일대일 대응하지 않습니다.',
      '캐시 키에 원본 셰이더 해시가 직접 기록되지 않아 유일 후보도 간접 근거입니다.',
      '동일한 메타데이터와 다른 비트코드만으로 드라이버 기계어 변화나 성능 향상을 확정할 수 없습니다.',
      '시작 전 검증 기록을 기준으로 새 항목과 대응 후보의 무결성을 재검사합니다. 전체 시드 내용은 재인증하지 않습니다.'
    ]};
}

// Only these known test trees are read. The marker is written once before
// launch. Do not choose a directory based on timestamps or user input.
function directory(path){
  const s=lstatSync(path,{bigint:true});
  assert(s.isDirectory()&&!s.isSymbolicLink(),'unsafe directory');
  return s;
}
function tree(...parts){
  let p=root;directory(p);
  for(const part of parts){p=join(p,part);directory(p)}
  return p;
}
function file(path){
  const s=lstatSync(path,{bigint:true});
  assert(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1n,'unsafe file');
  return s;
}
const identity=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/');
function stable(path,max=limit){
  const s=file(path);
  assert(s.size>0n&&s.size<=BigInt(max),'unexpected file size');
  const b=readFileSync(path);
  assert(s.size===BigInt(b.length)&&identity(s)===identity(file(path)),'file changed during read');
  return b;
}
function checkpoint(log){
  const before=file(log),fd=openSync(log,'r');
  try{
    const buf=Buffer.alloc(Math.min(8<<20,Number(before.size)));
    let offset=0;
    while(offset<buf.length){
      const n=readSync(fd,buf,offset,Math.min(65536,buf.length-offset),offset);
      assert(n>0,'log truncated');
      const found=buf.subarray(Math.max(0,offset-1000),offset+n).includes('startup cache reuse');
      offset+=n;
      if(!found)continue;
      const result=startup(buf.subarray(0,offset));
      if(result){
        const after=fstatSync(fd,{bigint:true});
        assert(after.dev===before.dev&&after.ino===before.ino&&after.size>=before.size);
        return result;
      }
    }
    assert.fail('complete startup checkpoint unavailable');
  }finally{closeSync(fd)}
}
export function validatePair(a,b){
  for(const [run,mode] of [[a,card],[b,remat]]){
    assert.deepEqual(run.receipt,{...seed,mode});
    const r=run.request;
    assert(r.balance===mode&&r.snapshotSha256===snapshot&&r.cardTimes===true&&r.sha256===nativeBuild('native2').exe);
    assert(r.mode==='off'&&r.fg===false&&r.rt==='hardware'&&r.requiredExtent==='3840x2160'&&r.cap===30);
    assert(hex64.test(r.inputSha256)&&hex64.test(r.iniSha256));
  }
  assert(!Object.hasOwn(a.request,'shaderProfile'));
  assert.deepEqual(b.request,{...a.request,balance:remat,shaderProfile:profile});
}
function run(mode){
  const json=p=>JSON.parse(stable(p,1<<20));
  const receipt=json(join(tree('reports',mode),'warm-'+mode+'.json'));
  const marker=json(join(tree('play-off','tests',snapshot.slice(0,20),mode),'started.json'));
  const parts=marker.run.split(/[\\/]/);
  assert(marker.mode===mode&&marker.snapshotSha256===snapshot);
  assert(parts.length===2&&parts[0]==='logs'&&/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-4k30-native2-(card|remat)$/.test(parts[1]));
  assert(parts[1].endsWith('-'+mode));
  const dir=tree('play-native2',...parts);
  return {receipt,id:parts[1],request:json(join(dir,'request.json')),startup:checkpoint(join(dir,'play.log.err'))};
}
function inventory(parts){
  const path=tree(...parts,'cache','shaders'),keys=[],stamp=createHash('sha256');
  stamp.update(identity(directory(path)));
  const entries=readdirSync(path).sort();
  assert.equal(entries.length,256,'unexpected VSH5 shard count');
  for(const [i,name] of entries.entries()){
    assert.equal(name,i.toString(16).padStart(2,'0'));
    const dir=join(path,name),before=identity(directory(dir));
    stamp.update(before);
    const files=readdirSync(dir,{withFileTypes:true});
    for(const f of files){
      assert(f.isFile()&&!f.isSymbolicLink()&&/^[a-f0-9]{62}$/.test(f.name),'unsettled or unsafe VSH5 shard');
      keys.push(name+f.name);
    }
    assert.equal(before,identity(directory(dir)),'shard changed during inventory');
  }
  keys.sort();
  return {keys,stamp:stamp.update(keys.join('')).digest('hex'),read(key){
    assert(hex64.test(key));return stable(join(path,key.slice(0,2),key.slice(2)));
  }};
}
export function checkStable(before,after){
  assert.equal(before.stamp,after.stamp,'inventory changed, retry after writes settle');
  assert.deepEqual(before.keys,after.keys,'key set changed');
}
export function auditRematCache(){
  const a=run(card),b=run(remat);
  validatePair(a,b);
  const input=mode=>['play-off','tests',snapshot.slice(0,20),mode];
  const paths=[['play-amd11','tests','43040b13dcdcfc813921','cone'],input(card),input(remat)];
  const before=paths.map(inventory);
  const delta=compareCaches(...before);
  assert.equal(delta.seedEntries,seed.stats.shaders.entries);
  assert.equal(delta.seedBytes,seed.stats.shaders.bytes);
  for(let i=0;i<paths.length;i++)checkStable(before[i],inventory(paths[i]));
  // Log growth beyond startup is allowed. A switched run, changed request,
  // changed receipt or rewritten startup prefix invalidates the observation.
  assert.deepEqual(a,run(card));assert.deepEqual(b,run(remat));
  return {runs:[a.id,b.id],warmReceiptSha256:seed.sha256,
    keySets:before.map(s=>sha(s.keys.join(''))),...evidence(delta,a.startup,b.startup)};
}
if(import.meta.main){
  assert.equal(process.argv.length,2);
  console.log(JSON.stringify(auditRematCache(),null,2));
}
