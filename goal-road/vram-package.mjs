// Verified local build and previously checked AMD support files. Never replace another installation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,relative,resolve,dirname,sep} from 'node:path';
import {sha} from './shadow-local.mjs';
import {verify} from './vram-results.mjs';
import {verifyCone} from '../goal-cone/variant.mjs';
import {ini,inspect} from './native-check.mjs';
import {SeedStore,stopped} from './seed.mjs';
import {vramTrialCache} from './warm.mjs';
import {trialRoot,checkRecording,recordingPath} from './lmb-storage.mjs';

export const base=resolve(import.meta.dirname,'..'),runtime=join(base,'play-vram2'),receipt=join(base,'reports/vram/checked');
export const engine='F2145B52995AC99C67592F6B59DC982493B1A677AD2AEABE55A4267445888264';
export const expected='27d2fb97c5793ddf2370010fc996b8d331c81aa8edbf8db0311c28a149fcc387';
const cargo=join(base,'bench-vram2/target/release/vodka.exe');
export function pathCheck(f,dir=true) {
  if(f.startsWith(trialRoot+sep))return checkRecording(f,dir);
  assert(f.startsWith(base+sep)&&resolve(f)===f);
  for(let p=f;p!==base;p=dirname(p)){
    const st=fs.lstatSync(p,{bigint:true});
    assert(!st.isSymbolicLink()&&fs.realpathSync.native(p)===p);
    if(p!==f||dir)assert(st.isDirectory());
    else {
      assert(st.isFile());
      if(f===cargo){
        const peer=fs.lstatSync(join(dirname(p),'deps/vodka.exe'),{bigint:true});
        assert(peer.isFile()&&!peer.isSymbolicLink()&&st.dev===peer.dev&&st.ino===peer.ino&&st.nlink===2n);
      }else assert.equal(st.nlink,1n);
    }
  }
  return f;
}
export const read=f=>fs.readFileSync(pathCheck(f,false));
export const fresh=(p,data)=>{
  if(p.startsWith(trialRoot+sep))recordingPath(p,false);
  pathCheck(dirname(p));fs.writeFileSync(p,data,{flag:'wx'});assert.equal(sha(read(p)),sha(data));
};
function manifest(){
 const prior=read(join(base,'play-amd11/files.json'));
 assert.equal(sha(prior),'da03e66004ac2a25eda475e22f9b98c5cc619037479a03393e4dda4017e307ca');
 const files=JSON.parse(prior);
 assert.equal(Object.keys(files).length,205);
 files['Jjamppong.exe']=engine;
 const json=JSON.stringify(files,null,2)+'\n';
 assert.equal(sha(json),expected);
 return {files,json};
}
export function integrity(){
 const {files}=manifest();
 assert.equal(sha(read(join(runtime,'files.json'))),expected);
 const allowed=new Set(['files.json','tests','logs','ultrawide']);
 for(const [name,digest] of Object.entries(files)){
   const target=resolve(runtime,name);assert.equal(relative(runtime,target),name);
   allowed.add(name.split(sep)[0]);
   assert.equal(sha(read(target)),digest.toLowerCase(),name);
 }
 assert.deepEqual(fs.readdirSync(runtime).sort(),[...allowed].sort());
 for(const sub of ['D3D12','fsr','licenses','shader-replace']){
   for(const n of fs.readdirSync(pathCheck(join(runtime,sub))))assert(files[join(sub,n)]);
 }
 for(const n of ['tests','logs'])pathCheck(join(runtime,n));
 assert.deepEqual(fs.readdirSync(pathCheck(join(runtime,'ultrawide'))),['uw-options.ini']);
 assert.equal(read(join(runtime,'ultrawide/uw-options.ini')).toString(),ini);
 assert.equal(verify().release,engine);
 verifyCone();
 const check=inspect();assert.equal(check.version,'1.0.2.1');
 return check.titleHash;
}
export function deploy(){
 stopped();assert.equal(verify().release,engine);verifyCone();inspect();
 const {files,json}=manifest();
 const origins=Object.entries(files).map(([name,digest])=>{
   const target=resolve(runtime,name);assert.equal(relative(runtime,target),name);
   const origin=name==='Jjamppong.exe'?cargo:join(base,'play-amd11',name);
   const payload=read(origin);assert.equal(sha(payload),digest.toLowerCase());
   return {target,payload};
 });
 stopped();fs.mkdirSync(runtime);pathCheck(runtime);
 for(const sub of ['tests','logs','ultrawide'])fs.mkdirSync(join(runtime,sub));
 for(const {target,payload} of origins){
   if(dirname(target)!==runtime)fs.mkdirSync(dirname(target),{recursive:true});
   fresh(target,payload);
 }
 fresh(join(runtime,'files.json'),json);fresh(join(runtime,'ultrawide/uw-options.ini'),ini);
 return integrity();
}
export function snapshot(arm,create=false){
 stopped();integrity();
 const store=new SeedStore(base);
 const record=store.vramTrial(arm,create);
 const cache=vramTrialCache(arm,create);
 assert.equal(cache,join(record.work,'cache'));
 assert.deepEqual(store.vramTrial(arm),record);
 assert.deepEqual(fs.readdirSync(record.work).sort(),['cache','data']);
 stopped();
 return {...record,cache};
}
if(import.meta.main){
 const [action,arm,...extra]=process.argv.slice(2);
 assert(!extra.length);
 if(action==='deploy'&&!arm){deploy();console.log(JSON.stringify({engine,expected,files:205}))}
 else if(action==='verify'&&!arm){integrity();console.log('verified')}
 else {
    assert(arm&&['prepare','check'].includes(action));
    const r=snapshot(arm,action==='prepare');
    console.log(JSON.stringify({mode:r.mode,input:r.derived,slots:r.slots,ini:r.iniSha256}));
 }
}
