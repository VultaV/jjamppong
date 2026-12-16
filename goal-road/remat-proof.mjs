// CPU-only reproduction of the two shader compiler configurations. Pinned local tools.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {join,resolve,relative} from 'node:path';
import {nativeBuild} from './native-builds.mjs';
import {runEnvironment} from './native-submit.mjs';
import {card,remat,probe} from './native-modes.mjs';

const root=resolve(import.meta.dirname,'..'), lab=join(root,'reports',remat);
const bench=join(root,'bench-native2'),deps=join(bench,'target/release/deps');
const src=join(bench,'crates/larp-gpu/src/shader_cache.rs');
const shader=join(deps,'liblarp_shader-f2c3133cbaed75f1.rlib');
const blake=join(deps,'libblake3-057263259eab4de2.rlib');
const tileMode=import.meta.main&&['compile-tiles','audit-tiles'].includes(process.argv[2]);
const name=tileMode?'tiles':'proof', helper=join(lab,'remat-'+name+'.exe'), scan=join(lab,name+'-scan.log');
const tiles=['9991e29feaa26e3e','67353810417f6c19','4e9b58cc637d9272'];
function file(p,dir=false){
  assert(!relative(root,p).startsWith('..')&&fs.realpathSync.native(p)===p);
  const m=fs.lstatSync(p);assert(!m.isSymbolicLink()&&(dir?m.isDirectory():m.isFile()&&m.nlink===1));return p;
}
const sha=p=>createHash('sha256').update(fs.readFileSync(file(p))).digest('hex').toUpperCase();
function pinned(){
  file(lab,true);file(bench,true);
  const libs=[src,shader,blake,join(root,'play-native2/Jjamppong.exe')].map(sha);
  assert.deepEqual(libs,['1935B7CEB22A266135B1C5639D29F2D41F8D8D4E056A5089F0F801073263E900',
    'E1DEE44A8226A73AFF13A48C5D1B90774ED3C125B00ECA640EC23AD6E8B92C1D',
    '7B9375A4B7663C3BBAE80AF2CB1FE9FE55415FC0D88FD148B1A1E7D5B1E5F392',nativeBuild('native2').exe]);
  return libs;
}
export function merged(text,cache,source){
  const cut=(a,b,offset=0)=>{
    const start=cache.indexOf(a,offset),end=cache.indexOf(b,start+1);
    assert(start>=0&&end>start);return cache.slice(start,end)
  };
  const fns=cut('fn hash_source_normalized','fn build()');
  const block=cut('for source in larp_shader::sources()', '*hash.finalize().as_bytes()',cache.indexOf('fn build()'))
    .replace('include_str!("shader_cache.rs")','include_str!(r"'+source+'")')
    .replace('crate::descriptor::host::probe_view_limit();','');
  assert(!block.includes('crate::descriptor::')&&block.includes(source));
  assert(text.includes('// ORIGINAL_HASH_FNS')&&text.includes('// ORIGINAL_BUILD_HASH'));
  return text.replace('// ORIGINAL_HASH_FNS',()=>fns).replace('// ORIGINAL_BUILD_HASH',()=>block);
}
function program(){
  const text=fs.readFileSync(file(join(import.meta.dirname,'remat-proof.rs')),'utf8');
  return merged(tileMode?tileDiagnostic(text):text,fs.readFileSync(file(src),'utf8'),src);
}
// Build a second, separately pinned offline reader using the same scanning,
// translation and cache verification functions as the baseline experiment.
export function tileDiagnostic(text){
  const change=(from,to)=>{
    const at=text.indexOf(from);
    assert(at>=0&&text.indexOf(from,at+from.length)<0,'incompatible reader source');
    text=text.replace(from,()=>to);
  };
  change('["39f0e9aeb156a61c","2620618869072a85","eb9a057a81d18c42"]',JSON.stringify(tiles));
  const i=text.indexOf('let case=match std::env::var("LARP_SHADER_PROFILES")'),j=text.indexOf('emit::set_host_amd(true);');
  assert(i>=0&&j>i);
  change(text.slice(i,j),[
   'assert!(std::env::var_os("LARP_SHADER_PROFILES").is_none());',
   'assert!(std::env::var_os("LARP_PAIRED_SHADOWS").is_none());',
   'let case=match std::env::var("LARP_CLASSIFIER_UINT").as_deref(){',
   '    Err(std::env::VarError::NotPresent)=>"tiles_default",',
   '    Ok("0")=>"tiles_offline", _=>panic!("unrecognized switch")',
   '};\n    '].join('\n    '));
  change('&& emit::classifier_uint()','&& emit::classifier_uint()==(case=="tiles_default")');
  change('assert!(found[0].is_some());','assert!(found.iter().all(Option::is_some));');
  return text;
}
function compile(){
  const libs=pinned();
  assert(!fs.existsSync(helper)&&!fs.existsSync(scan));
  const input=program();
  const compiler=join(process.env.USERPROFILE,'.rustup/toolchains/1.98.1-x86_64-pc-windows-msvc/bin/rustc.exe');
  const args=['--edition=2024','--crate-name','remat_proof','-C','target-cpu=x86-64-v3',
    '-C','opt-level=1','-C','lto=thin','-L','dependency='+deps,'--extern','blake3='+blake,
    '--extern','larp_shader='+shader,'-o',helper,'-'];
  const result=spawnSync(compiler,args,{cwd:lab,input,encoding:'utf8',windowsHide:true});
  if(result.status!==0)throw Error(result.stderr||result.error||'compiler failed');
  const manifest={libs,toolchain:'1.98.1',compiledInput:createHash('sha256').update(input).digest('hex'),exe:sha(helper)};
  fs.writeFileSync(join(lab,name+'-build.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  console.log(manifest);
}
export function parse(stdout,required=probe){
  const [header,...rows]=stdout.trim().split(/\r?\n/);
  const [,mode,build,count,wave32]=/^run (card|remat|shadow_offline|tiles_default|tiles_offline) ([a-f0-9]{64}) (\d+) (true|false)$/.exec(header)??[];
  assert(build&&Number(count)>0);
  const entries={};
  for(const line of rows){
    const [,id,container,rules,key,bytes,dxil,a,b,sourceBytes]=/^probe ([0-9a-f]{16}) ([0-9a-f]{64}) ([0-9a-f]{64}) ([0-9a-f]{64}) (\d+) ([0-9a-f]{64}) (true|false) (true|false) (\d+)$/.exec(line)??[];
    assert(id&&!entries[id]&&container.startsWith(id)&&Number(bytes)>32&&Number(sourceBytes)>32);
    entries[id]={container,rules,key,bytes:+bytes,dxil,cardByteMatch:a==='true',rematByteMatch:b==='true',sourceBytes:+sourceBytes};
  }
  assert(entries[required]);
  return {mode,build,records:+count,hostUsesWave32:wave32==='true',entries};
}
export function assess(runs,cache){
  const [a,b,c]=runs;
  assert.deepEqual(runs.map(r=>r.mode),['card','remat','shadow_offline']);
  assert(a.build===b.build&&a.build!==c.build);
  for(const run of [b,c]){
    assert.deepEqual(Object.keys(a.entries),Object.keys(run.entries));
    assert(a.records===run.records&&a.hostUsesWave32===run.hostUsesWave32);
    for(const id of Object.keys(a.entries))assert.equal(a.entries[id].container,run.entries[id].container);
  }
  const u=a.entries[probe],v=b.entries[probe];
  const relevant=cache.delta.compute.filter(x=>x.entry.key===v.key&&x.seedCandidate?.key===u.key);
  const directMappingConfirmed=relevant.length===1&&u.cardByteMatch&&v.rematByteMatch&&!v.cardByteMatch&&
    u.rules!==v.rules&&u.dxil!==v.dxil&&relevant[0].bitcodeChanged===true&&
    u.bytes===relevant[0].seedCandidate.dxilBytes&&v.bytes===relevant[0].entry.dxilBytes;
  const shadows=Object.keys(a.entries).filter(k=>k!==probe).map(k=>({
    id:k,rematUnchanged:a.entries[k].dxil===b.entries[k].dxil&&a.entries[k].key===b.entries[k].key,
    pairedOffChanged:a.entries[k].dxil!==c.entries[k].dxil,matchedControl:a.entries[k].cardByteMatch
  }));
  return {directMappingConfirmed,shadows,runs,gpuIsaConfirmed:false,dispatchConfirmed:false,performanceClaim:null};
}
function audit(){
  const libs=pinned();
  const build=JSON.parse(fs.readFileSync(file(join(lab,name+'-build.json'))));
  assert.deepEqual(libs,build.libs);
  assert.equal(build.compiledInput,createHash('sha256').update(program()).digest('hex'));
  const log=fs.readFileSync(file(scan),'utf8');
  assert(log.includes('SHA256 '+build.exe)&&log.includes('remat-'+name+'.exe found no threats.')&&log.trimEnd().endsWith('ExitCode 0'));
  for(const d of ['native2-card','native2-remat']){
    const w=join(root,'play-off/tests/c8e5b03b2452caf7c343',d,'cache');
    file(join(w,'shaders'),true);
    if(d===card)file(join(w,'pipelines/created-shaders.bin'));
  }
  const envBase={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR};
  const cases=tileMode?['tiles_default','tiles_offline']:[card,remat,'shadow_offline'];
  const runs=cases.map(m=>{
    const env=runEnvironment(m===remat?remat:card,envBase,{cache:'unused',data:'unused',frames:'unused',trace:'unused'},nativeBuild('native2').exe);
    if(m==='tiles_offline')env.LARP_CLASSIFIER_UINT='0';
    if(m==='shadow_offline')env.LARP_PAIRED_SHADOWS='0';
    assert.equal(sha(helper),build.exe);
    const r=spawnSync(helper,[],{env,cwd:root,encoding:'utf8',timeout:120000,windowsHide:true});
    if(r.status!==0)throw Error(r.stderr||r.error||'proof failed');
    return parse(r.stdout,tileMode?tiles[0]:probe)
  });
  if(tileMode){const result=tileComparison(runs);console.log(JSON.stringify(result,null,2));return}
  const out=assess(runs,JSON.parse(fs.readFileSync(file(join(lab,'startup-cache.json')))));
  console.log(JSON.stringify(out,null,2));
  if(!out.directMappingConfirmed)process.exitCode=2;
}
export function tileComparison(runs){
  const [a,b]=runs;
  assert.deepEqual(runs.map(r=>r.mode),['tiles_default','tiles_offline']);
  assert(a.build!==b.build&&a.records===b.records&&a.hostUsesWave32===b.hostUsesWave32);
  for(const run of runs)assert.deepEqual(Object.keys(run.entries),tiles);
  const observations=tiles.map(id=>{
    const x=a.entries[id],y=b.entries[id];assert.equal(x.container,y.container);
    return {id,cardMatched:x.cardByteMatch,rematMatched:x.rematByteMatch,
      ruleChanged:x.rules!==y.rules,dxilChanged:x.dxil!==y.dxil};
  });
  return {observations,runs,executionVerified:false,artifactFixed:null};
}
if(import.meta.main){
  assert(process.argv.length===3&&['compile','audit','compile-tiles','audit-tiles'].includes(process.argv[2]));
  if(process.argv[2].startsWith('compile'))compile();else audit();
}
