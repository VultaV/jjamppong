// Build a separate experiment from the verified VRAM2 source. Never touch play directories.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,realpathSync,lstatSync,readdirSync,mkdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {sha} from './shadow-local.mjs';
import {patchBudget} from './lmb-budget.mjs';
import {patchDiscard} from './lmb-discard.mjs';
import {patchPilot,patchCamera} from './lmb-pilot.mjs';
import {wake,director} from './lmb-wake.mjs';
import {idle,lookInfo} from './lmb-idle.mjs';
import {guardSubmission} from './pilot-submit.mjs';
import {traceTiles} from './pilot-tiles.mjs';
import {minute} from './pilot-minute.mjs';
import {hostMap,scope} from './lmb-focus.mjs';
import {rawRemoval,largerJournal} from './lmb-recovery.mjs';
import {paced} from './lmb-pace.mjs';
import {readers,completion} from './lmb-anchor.mjs';
import {snapshotHost,shaderProbe} from './lmb-snapshot.mjs';
import {retainUploads} from './lmb-retain.mjs';
import {relayEvidence,observeExpiry} from './lmb-relay.mjs';
import {gpuSums} from './lmb-gpu-sums.mjs';
import {zeroOutputs} from './lmb-zero.mjs';
import {observe} from './lmb-c56obs.mjs';
import {observeQuality} from './lmb-qobserve.mjs';
import {page40} from './lmb-page40.mjs';
import {flight40} from './lmb-flight40.mjs';
import {triple} from './lmb-triple.mjs';
import {refit44,list44} from './lmb-refit44.mjs';
import {refit45} from './lmb-refit45.mjs';
import {refit46} from './lmb-refit46.mjs';
const root=resolve(import.meta.dirname,'..'),gpu='crates/larp-gpu/src/';
function profile(mode){
 if(mode==='native48')return {src:join(root,'bench-lmb-refit46'),dest:join(root,'bench-lmb-native48'),
   report:join(root,'reports/vram/lmb-native48'),origin:'c84fdb8b117c170f48e986acd015ca84fd74331a0aa89e3bad30af29587b6c1b'};
 if(mode==='refit46')return {src:join(root,'bench-lmb-refit45'),dest:join(root,'bench-lmb-refit46'),
   report:join(root,'reports/vram/lmb-refit46'),origin:'a1c092269cd252e4e30b09cf5f7a245fd40d292674e22a7abd6d646927d4997f'};
 if(mode==='refit45')return {src:join(root,'bench-lmb-triple'),dest:join(root,'bench-lmb-refit45'),
   report:join(root,'reports/vram/lmb-refit45'),origin:'f53c67d60439de3c5d9fa6182d84be6754c6d5cb6de070b14e3fbdc961b0b3b3'};
 if(mode==='refit')return {src:join(root,'bench-lmb-triple'),dest:join(root,'bench-lmb-refit'),
   report:join(root,'reports/vram/lmb-refit'),origin:'f53c67d60439de3c5d9fa6182d84be6754c6d5cb6de070b14e3fbdc961b0b3b3'};
 if(mode==='triple')return {src:join(root,'bench-lmb-flight'),dest:join(root,'bench-lmb-triple'),
   report:join(root,'reports/vram/lmb-triple'),origin:'3c92bd03aba0f185db3fd993d0339fff4b0e203b9355506750134e9acc024c7f'};
 if(mode==='flight'){
   return {src:join(root,'bench-lmb-profile'),dest:join(root,'bench-lmb-flight'),
     report:join(root,'reports/vram/lmb-flight'),
     origin:'b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd'};
 }
 if(mode==='qobserve'){
   return {src:join(root,'bench-lmb-profile'),dest:join(root,'bench-lmb-qobserve'),
     report:join(root,'reports/vram/lmb-qobserve'),
     origin:'b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd'};
 }
 if(mode==='c56obs'){
   return {src:join(root,'bench-lmb-profile'),dest:join(root,'bench-lmb-c56obs'),
     report:join(root,'reports/vram/lmb-c56obs'),
     origin:'b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd'};
 }
 if(mode==='native-profile'){
   return {src:join(root,'bench-lmb-profile'),dest:join(root,'bench-lmb-native-profile'),
     report:join(root,'reports/vram/lmb-native-profile'),
     origin:'b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd'};
 }
 if(mode==='zero-product'){
   return {src:join(root,'bench-lmb-profile'),dest:join(root,'bench-lmb-zero'),
     report:join(root,'reports/vram/lmb-zero'),
     origin:'b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd'};
 }
 if(mode==='timed-graphics'){
   return {src:join(root,'bench-lmb-relay'),dest:join(root,'bench-lmb-profile'),
     report:join(root,'reports/vram/lmb-profile'),
     origin:'da0a397a569ea4c268fd8dd66c4fca6480b12467d56601aee77fdfcf1d67cc9e'};
 }
 if(mode==='relay-evidence'){
   return {src:join(root,'bench-lmb-anchor'),dest:join(root,'bench-lmb-relay'),
     report:join(root,'reports/vram/lmb-relay'),
     origin:'51755f129d6b3bea60ba9ef05398f24b5b29a7fba761d48e569308681ef8dfa4'};
 }
 if(mode==='retain-quality'){
   return {src:join(root,'bench-lmb-anchor'),dest:join(root,'bench-lmb-retain'),
     report:join(root,'reports/vram/lmb-retain'),
     origin:'51755f129d6b3bea60ba9ef05398f24b5b29a7fba761d48e569308681ef8dfa4'};
 }
 if(mode==='native-minute'){
   return {src:join(root,'bench-lmb-anchor'),dest:join(root,'bench-lmb-native'),
     report:join(root,'reports/vram/lmb-native'),
     origin:'51755f129d6b3bea60ba9ef05398f24b5b29a7fba761d48e569308681ef8dfa4'};
 }
 if(mode==='snapshot-shader'){
   return {src:join(root,'bench-lmb-copy'),dest:join(root,'bench-lmb-uav'),
     report:join(root,'reports/vram/lmb-uav'),
     origin:'aac2120120d32e1e3fd25480cc3097201c0cc3cbe0fa87f4908fd624d6e9261a'};
 }
 if(mode==='snapshot-copy'){
   return {src:join(root,'bench-lmb-anchor'),dest:join(root,'bench-lmb-copy'),
     report:join(root,'reports/vram/lmb-copy'),
     origin:'51755f129d6b3bea60ba9ef05398f24b5b29a7fba761d48e569308681ef8dfa4'};
 }
 if(mode==='pace-probe'){
   return {src:join(root,'bench-lmb-anchor'),dest:join(root,'bench-lmb-probe'),
     report:join(root,'reports/vram/lmb-probe'),
     origin:'51755f129d6b3bea60ba9ef05398f24b5b29a7fba761d48e569308681ef8dfa4'};
 }
 if(mode==='anchor-quality'){
   return {src:join(root,'bench-lmb-pace'),dest:join(root,'bench-lmb-anchor'),
     report:join(root,'reports/vram/lmb-anchor'),
     origin:'0478fa74190b1bd5a259e95c0e39bc53ec41ef66d0fa33e89af606a7a99a4fe5'};
 }
 if(mode==='pace-quality'){
   return {src:join(root,'bench-lmb-recovery'),dest:join(root,'bench-lmb-pace'),
     report:join(root,'reports/vram/lmb-pace'),
     origin:'f43d9a87b2a0c3bcc24158144eb7f30110fbb0869a4a87eeb5854a8872892196'};
 }
 if(mode==='recovery-quality'){
   return {src:join(root,'bench-lmb-focus'),dest:join(root,'bench-lmb-recovery'),
     report:join(root,'reports/vram/lmb-recovery'),
     origin:'422280e335c22201f0a4350924602443f28a22bd43bddbb60999c473ac9f1f9f'};
 }
 if(mode==='focus-quality'){
   return {src:join(root,'bench-lmb-minute'),dest:join(root,'bench-lmb-focus'),
     report:join(root,'reports/vram/lmb-focus'),
     origin:'d908ff755ce53ac1dadaff46db851f458beffe68bffc081c9811d46af553e263'};
 }
 if(mode==='minute-quality'){
   return {src:join(root,'bench-lmb-check'),dest:join(root,'bench-lmb-minute'),
     report:join(root,'reports/vram/lmb-minute'),
     origin:'672d50b2dea72b0b495449010f9568cf3ea4b309335005a7c2c9a492bd9dd2eb'};
 }
 if(mode==='tiles-check'){
   return {src:join(root,'bench-lmb-tiles'),dest:join(root,'bench-lmb-check'),
     report:join(root,'reports/vram/lmb-check'),
     origin:'5a4f716f14bbeca2abd12826a8258e6f283af5d22be73a9eeefdd2740e7102dd'};
 }
 if(mode==='tiles-quality'){
   return {src:join(root,'bench-lmb-guard'),dest:join(root,'bench-lmb-tiles'),
     report:join(root,'reports/vram/lmb-tiles'),
     origin:'cd112b046dfcb34ad2bca98168d70c4590abb21b821568eec126735dbb7b6279'};
 }
 if(mode==='guard-quality'){
   return {src:join(root,'bench-lmb-qs'),dest:join(root,'bench-lmb-guard'),
     report:join(root,'reports/vram/lmb-guard'),
     origin:'5c1bfcd7f2e0b018fe6a5b9e7484a1c66161dc97a71449110f2a893f03aba7c5'};
 }
 if(mode==='idle-quality'){
   return {src:join(root,'bench-lmb-fsr'),dest:join(root,'bench-lmb-qs'),
     report:join(root,'reports/vram/lmb-qs'),
     origin:'07b076df1b27b25930af1a455eeb74c25ac50dd96923ef22146ebfe8cd9824f2'};
 }
 if(mode==='idle'){
   return {src:join(root,'bench-lmb-wake'),dest:join(root,'bench-lmb-idle'),
     report:join(root,'reports/vram/lmb-idle'),
     origin:'bdafd020ec5cbc8657648f1565b92aba630d7ef4df64ff94253a8b7ac66100f0'};
 }
 if(mode==='wake'){
   return {src:join(root,'bench-lmb-camera'),dest:join(root,'bench-lmb-wake'),
     report:join(root,'reports/vram/lmb-wake'),
     origin:'4b5887a3e1db3f7391d9156ef12275391448576d7fbe5efb5dd61fdaec574c68'};
 }
 if(mode==='camera'){
   return {src:join(root,'bench-lmb-pilot'),dest:join(root,'bench-lmb-camera'),
     report:join(root,'reports/vram/lmb-camera'),
     origin:'690c4c0493f19c56ee90f738b2da75e63a2a1d105b2de0fabf0639b6ddb7838f'};
 }
 if(mode==='pilot'){
   return {src:join(root,'bench-lmb'),dest:join(root,'bench-lmb-pilot'),
     report:join(root,'reports/vram/lmb-pilot'),
     origin:'1eb9643b2b7d2c7efd16643c1247b96390f6e16c11689355fa53883e095161ce'};
 }
 if(mode==='lmb'||mode==='lmb-quality'){
   const q=mode==='lmb-quality',suffix=q?'-fsr':'';
   return {src:join(root,'bench-water'+suffix),dest:join(root,'bench-lmb'+suffix),
     report:join(root,'reports/vram/lmb'+suffix),
     origin:q?'390aa9752fc65afc0749dfc991e377a2bae7bd3ab368c05976ada9de2e9c6eea':
     '549e68a1ec39cb1ae4efbb97f5e3e7d1f29bd6f77567c4ae8d73331c49b5c154'};
 }
 assert(['native','quality'].includes(mode));
 const quality=mode==='quality',suffix=quality?'-fsr':'';
 return {src:join(root,quality?'bench-vram-fsr':'bench-vram2'),dest:join(root,'bench-water'+suffix),
   report:join(root,'reports/vram/water'+suffix),
   origin:quality?'015dbf754f1d32a54977265f3626f4ec91cb7fbaa803b2a55e865e072cd8aee0':
    '4047144f89bb0f4beb51254202e3fbc6448684f9c654c296e08c90b0f4db6b41'};
}
function folder(f){assert(lstatSync(f).isDirectory()&&realpathSync.native(f)===f,f)}
function read(f){
 const s=lstatSync(f);
 assert(s.isFile()&&s.nlink===1&&realpathSync.native(f)===f,f);
 return readFileSync(f);
}
function collect(dir,sub='',map=new Map()){
 folder(resolve(dir,sub));
 for(const item of readdirSync(join(dir,sub),{withFileTypes:true})){
   assert(!item.isSymbolicLink());
   if(!sub&&item.name==='target'){folder(join(dir,'target'));continue;}
   const rel=sub+item.name;
   if(item.isDirectory())collect(dir,rel+'/',map);
   else {assert(item.isFile());map.set(rel,sha(read(join(dir,rel))));}
 }
 return map;
}
const hashTree=m=>sha(JSON.stringify([...m].sort(([a],[b])=>a<b?-1:a>b?1:0)));
function once(s,at,r){
 const parts=s.split(at);
 assert.equal(parts.length,2,at);
 return parts[0]+r+parts[1];
}

// Yotikz 08eba51527f710ec0712b59b004f19a0b48464a5 motivated checking
// all three rows. Also substitute a finite affine transform before the AS build.
// Keep the application's index, ID, address lookup, copy table and miss policy.
export function guard(s){
 return once(s,'    uint2 blas = d3.zw;',[
 '    // Integer comparisons preserve all finite values, including subnormals.',
 '    const uint4 magnitude = uint4(0x7fffffffu, 0x7fffffffu, 0x7fffffffu, 0x7fffffffu);',
 '    uint4 peak = max(d0 & magnitude, max(d1 & magnitude, d2 & magnitude));',
 '    if (any(peak > 0x7f7fffffu)) {',
 '        d0 = uint4(0x3f800000u, 0u, 0u, 0u);',
 '        d1 = uint4(0u, 0x3f800000u, 0u, 0u);',
 '        d2 = uint4(0u, 0u, 0x3f800000u, 0u);',
 '        d3.x &= 0x00ffffffu;',
 '    }',
 '    uint2 blas = d3.zw;'].join('\n'));
}
export function outputs(mode='native'){
 const {src}=profile(mode);
 if(mode==='refit46'){
   const path=gpu+'rt.rs';
   return {[path]:Buffer.from(refit46(read(join(src,path)).toString()))};
 }
 if(mode==='refit'||mode==='refit45'){
   return Object.fromEntries([['rt.rs',mode==='refit'?refit44:refit45],['list.rs',list44]].map(([file,patch])=>{
     const path=gpu+file;
     return [path,Buffer.from(patch(read(join(src,path)).toString()))];
   }));
 }
 if(mode==='triple'){
   const name=gpu+'host.rs';
   return {[name]:Buffer.from(triple(read(join(src,name)).toString()))};
 }
 if(mode==='flight'){
   const changes=outputs('qobserve');
   for(const [file,fn] of [['host.rs',flight40],['residency.rs',page40]])
     changes[gpu+file]=Buffer.from(fn(read(join(src,gpu+file)).toString()));
   changes[gpu+'host/flight40.rs']=read(join(import.meta.dirname,'lmb-flight40.rs'));
   return changes;
 }
 if(mode==='qobserve'){
   const file='crates/larp-hle/src/settings.rs';
   return {[file]:observeQuality(read(join(src,file)))};
 }
 if(mode==='c56obs'){
   const files=['list','list/thin','host','water_interval'];
   return Object.fromEntries([...files.map(name=>{
     const file=gpu+name+'.rs';
     return [file,Buffer.from(observe(name,read(join(src,file)).toString()))];
   }),[gpu+'list/c56obs.rs',read(join(import.meta.dirname,'lmb-c56obs.rs'))]]);
 }
 if(mode==='native-profile'||mode==='native48'){
   const changes=outputs('native-minute');
   const anchor=profile('native-minute').src;
   for(const file of Object.keys(changes))assert.deepEqual(read(join(src,file)),read(join(anchor,file)),file);
   return changes;
 }
 if(mode==='zero-product')return zeroOutputs(src);
 if(mode==='timed-graphics'){
   const zones=gpu+'cardzones.rs';
   return {[zones]:Buffer.from(gpuSums(read(join(src,zones)).toString()))};
 }
 if(mode==='relay-evidence'){
   const host=gpu+'host.rs',wait=gpu+'host/cardwait.rs';
   return {[host]:Buffer.from(relayEvidence(read(join(src,host)).toString())),
           [wait]:Buffer.from(observeExpiry(read(join(src,wait)).toString()))};
 }
 if(mode==='retain-quality'){
   const host=gpu+'host.rs';
   return {[host]:Buffer.from(retainUploads(read(join(src,host)).toString()))};
 }
 if(mode==='native-minute'){
   // Only restore the native resolution/capacity checks. Keep the measured
   // renderer, RT lifetime guard, input handshake and frame logger unchanged.
   const guard=profile('idle').dest,hashes=collect(guard);
   assert.equal(hashTree(hashes),'6232bf2a964767d261965eb3fc9ed002212e3b87b9e3b89a9bff2133192781b4');
   const repl=['apps/larp/src/hooks.rs','apps/larp/src/run.rs',
     ...['lib','options','patches'].map(f=>'crates/larp-ultrawide/src/'+f+'.rs')];
   const input='crates/larp-hle/src/modules/gameinput/bench.rs';
   const changed=Object.fromEntries(repl.map(f=>{
     const bytes=read(join(guard,f));
     assert.equal(sha(bytes),hashes.get(f));
     assert.notEqual(sha(bytes),sha(read(join(src,f))));
     return [f,bytes];
   }));
   return {...changed,[input]:Buffer.from(once(read(join(src,input)).toString(),'-4k60-lmb-{arm}','-4k30-lmb-{arm}'))};
 }
 if(mode==='snapshot-shader'){
   const hw=gpu+'host/wait_test_support.rs';
   const part=name=>read(join(import.meta.dirname,name)).toString().replaceAll('\r\n','\n');
   const test=shaderProbe(part('lmb-copy-probe.rs'),part('lmb-snapshot-kernel.rs'));
   return {[hw]:Buffer.concat([read(join(src,hw)),Buffer.from('\n'+test)])};
 }
 if(mode==='snapshot-copy'){
   const host=gpu+'host.rs',sync=gpu+'barriers.rs',hw=gpu+'host/wait_test_support.rs';
   const append=(file,fragment)=>Buffer.concat([read(join(src,file)),Buffer.from('\n'),read(join(import.meta.dirname,fragment))]);
   return {[host]:Buffer.from(snapshotHost(read(join(src,host)).toString())),
      [sync]:append(sync,'lmb-snapshot.rs'),[hw]:append(hw,'lmb-copy-probe.rs')};
 }
 if(mode==='pace-probe'){
   const sparse=gpu+'sparse.rs',idle=gpu+'vram_idle.rs',hw=gpu+'host/wait_test_support.rs';
   const data=f=>read(join(src,f)).toString().replaceAll('\r\n','\n');
   const entry='pub(crate) fn rt_pressure(host: &Host) {';
   const pick='        if early {\n            crate::sparse::idle_test::rt_pressure(host);';
   const guard='        if std::env::var("JJAM_RT_PACE").as_deref() == Ok("1") && !early {\n            crate::sparse::idle_test::rt_pace_probe(host);\n        } else if early {\n            crate::sparse::idle_test::rt_pressure(host);';
   const fixture=read(join(import.meta.dirname,'lmb-probe.rs')).toString();
   return {[sparse]:Buffer.from(once(data(sparse),entry,fixture+'\n'+entry)),
           [idle]:Buffer.from(data(idle)+'\n#[cfg(all(test,windows))]\nimpl Pace { pub(super) fn frame_boundary_for_probe(&mut self) { self.frame = None; } }\n'),
           [hw]:Buffer.from(once(data(hw),pick,guard))};
 }
 if(mode==='anchor-quality'){
   const rt=gpu+'rt.rs',host=gpu+'host.rs';
   return {[rt]:Buffer.from(readers(read(join(src,rt)).toString(),read(join(import.meta.dirname,'lmb-anchor.rs')).toString())),
           [host]:Buffer.from(completion(read(join(src,host)).toString()))};
 }
 if(mode==='pace-quality'){
   const files=Object.fromEntries(['cardmem','sparse','vram_idle'].map(n=>[n,read(join(src,gpu+n+'.rs')).toString()]));
   const policy=read(join(import.meta.dirname,'lmb-pace.rs')).toString();
   return Object.fromEntries(Object.entries(paced(files,policy)).map(([n,s])=>[gpu+n+'.rs',Buffer.from(s)]));
 }
 if(mode==='recovery-quality'){
   const map=gpu+'renderopt.rs',host=gpu+'host.rs',journal=gpu+'tile_log.rs';
   const original=read(join(root,'bench-lmb-minute',map));
   assert.equal(sha(original),'1f5d2b6e4ebc4b53edbc88602b6ea8972f257ce4e6187941bc9b1b066411c945');
   return {[map]:original,[host]:Buffer.from(rawRemoval(read(join(src,host)).toString())),
      [journal]:Buffer.from(largerJournal(read(join(src,journal)).toString()))};
 }
 if(mode==='focus-quality'){
   const map=gpu+'renderopt.rs',sync=gpu+'barriers.rs';
   return {[map]:Buffer.from(hostMap(read(join(src,map)).toString())),
           [sync]:Buffer.from(scope(read(join(src,sync)).toString()))};
 }
 if(mode==='minute-quality'){
   const file='crates/larp-hle/src/modules/gameinput/bench.rs',png=gpu+'capture.rs';
   const {bench,capture}=minute(read(join(src,file)).toString(),read(join(src,png)).toString());
   return {[file]:Buffer.from(bench),[png]:Buffer.from(capture)};
 }
 if(mode==='tiles-check'){
   const file=gpu+'rt.rs';
   let rt=read(join(src,file)).toString();
   for(const [name,type] of [['foreign_writer_can_be_cancelled','(u64, u64)'],['no_foreign_only_anchor','u64']]){
     const target='    fn jjam_refit_'+name+'() {\n        let mut v = Versions::new();';
     rt=once(rt,target,target.replace('Versions::new','Versions::<'+type+'>::new'));
   }
   return {[file]:Buffer.from(rt)};
 }
 if(mode==='tiles-quality'){
   const get=n=>read(join(src,gpu+n+'.rs')).toString();
   const changed=traceTiles({heaps:get('heaps'),sparse:get('sparse'),rt:get('rt'),host:get('host')});
   const lib=once(get('lib'),'mod lmb_budget;', 'mod lmb_budget;\nmod tile_log;');
   const tile_log=read(join(import.meta.dirname,'pilot-tiles.rs'));
   return Object.fromEntries(Object.entries({lib,tile_log,...changed}).map(([n,b])=>[gpu+n+'.rs',Buffer.from(b)]));
 }
 if(mode==='guard-quality'){
   const file=gpu+'host/sendprep.rs';
   return {[file]:Buffer.from(guardSubmission(read(join(src,file))))};
 }
 if(mode==='idle-quality'){
   const dir='crates/larp-hle/src/';
   const patch=(f,fn)=>[dir+f,Buffer.from(fn(read(join(src,dir+f)).toString()))];
   return Object.fromEntries([
     patch('mouselook.rs',lookInfo),patch('vehicle.rs',director),
     patch('modules/gameinput/bench.rs',s=>once(idle(wake(patchCamera(patchPilot(s)))),
       '-4k30-lmb-{arm}','-4k60-lmb-{arm}'))
   ]);
 }
 if(mode==='idle'){
   const name='crates/larp-hle/src/modules/gameinput/bench.rs',m='crates/larp-hle/src/mouselook.rs';
   return {[name]:Buffer.from(idle(read(join(src,name)).toString())),
     [m]:Buffer.from(lookInfo(read(join(src,m)).toString()))};
 }
 if(mode==='wake'){
   const name='crates/larp-hle/src/modules/gameinput/bench.rs',v='crates/larp-hle/src/vehicle.rs';
   return {[name]:Buffer.from(wake(read(join(src,name)).toString())),
     [v]:Buffer.from(director(read(join(src,v)).toString()))};
 }
 if(mode==='pilot'||mode==='camera'){
   const name='crates/larp-hle/src/modules/gameinput/bench.rs';
   return {[name]:Buffer.from((mode==='pilot'?patchPilot:patchCamera)(read(join(src,name)).toString()))};
 }
 const get=f=>read(join(src,gpu+f+'.rs')).toString();
 const changes={};
 const put=(name,s)=>{changes[gpu+name+'.rs']=Buffer.from(s);};
 if(mode==='lmb'||mode==='lmb-quality'){
   put('lib',once(get('lib'),'mod water_interval;', 'mod water_interval;\nmod lmb_budget;\nmod lmb_discard;'));
   put('barriers',patchDiscard(get('barriers')));
   put('cardmem',patchBudget(get('cardmem')));
   put('water_interval',once(get('water_interval'),'        let next = crate::rt::water_counts();',
     '        crate::lmb_budget::report();\n        let next = crate::rt::water_counts();'));
   for(const n of ['budget','discard'])put('lmb_'+n,read(join(import.meta.dirname,'lmb-'+n+'.rs')).toString());
   return changes;
 }
 put('lib',once(get('lib'),'mod shadow_report;', 'mod shadow_report;\nmod water_report;\nmod water_interval;'));
 let draw=get('draw');
 for(const [groups,count] of [['Some([x, y, z])','1'],['None','max']]){
   const line='crate::shadow_report::recorded(p, '+groups+', self.scratch.tile);';
   draw=once(draw,line,line+'\n            crate::water_report::recorded(p, '+groups+', '+count+', calls);');
 }
 put('draw',draw);
 let host=get('host');
 for(const [line,extra] of [
   ['    intervals: Vec<u32>,','    water: Option<crate::water_interval::Window>,'],
   ['            intervals: Vec::new(),','            water: crate::water_interval::Window::configured(),'],
   ['                times.iter().map(|&us| u64::from(us)).sum::<u64>(),\n            );','            crate::water_report::report();'],
   ['            crate::frametimes::note(dt_us);',[
   '            if let Some(w) = &mut self.water {',
   '                w.sample(before, now, dt_us, [h_us[HITCH_PRESENT], h_us[HITCH_GPU_WAIT], h_us[HITCH_PSO_WAIT]], thresh != 0);',
   '            }'].join('\n')]])host=once(host,line,line+'\n'+extra);
 put('host',host);
 put('cardmem', get('cardmem')+'\n'+[
   '/// Observe the existing snapshot without asking DXGI again or waiting.',
   'pub(crate) fn water_snapshot() -> Option<(u64, u64, u64)> {',
   '    let cached = LOOK.try_lock().ok()?;',
   '    let f = cached.figures?;',
   '    Some((cached.frame, f.used, f.budget))',
   '}',''].join('\n'));
 const rt=guard(get('rt'))+'\n'+[
   '/// Independent, non-destructive snapshots for release measurements.',
   'pub(crate) fn water_counts() -> [u64; 7] {',
   '    let n = |i: usize| C[i].load(Ordering::Relaxed);',
   '    let refused = (C_REFUSED..C_PREBUILD_ZERO).map(n).sum();',
   '    let skipped = P.iter().map(|row| row[P_DROPPED].load(Ordering::Relaxed)).sum();',
   '    [n(C_BUILDS), n(C_UPDATES), n(C_TOPS), n(C_REHYDRATES), n(C_COPIES), refused, skipped]',
   '}',''].join('\n');
 put('rt',rt);
 for(const name of ['report','interval'])put('water_'+name,read(join(import.meta.dirname,'water-'+name+'.rs')).toString());
 return changes;
}
export {collect as collectSource,hashTree as sourceDigest,read as readSource,folder as checkFolder};
export function stage(create=false,mode='native'){
 const {src,dest,report,origin}=profile(mode);
 for(const p of [root,dirname(report),import.meta.dirname])folder(p);
 const files=collect(src);
 assert.equal(hashTree(files),origin);
 const changes=outputs(mode),next=new Map(files);
 for(const [rel,b] of Object.entries(changes))next.set(rel,sha(b));
 const additions=['tiles-quality','c56obs','flight'].includes(mode)?1:['pilot','camera','wake','idle','idle-quality','guard-quality','tiles-check','minute-quality','focus-quality','recovery-quality','pace-quality','anchor-quality','pace-probe','snapshot-copy','snapshot-shader','native-minute','native-profile','retain-quality','relay-evidence','timed-graphics','zero-product','qobserve','triple','refit','refit45','refit46','native48'].includes(mode)?0:2;
 assert.equal(next.size,files.size+additions);
 const result={origin,output:hashTree(next),count:next.size,changed:Object.keys(changes).map(path=>({path,before:files.get(path)??null,after:next.get(path)}))};
 const inst=(changes[gpu+'rt.rs']??read(join(src,gpu+'rt.rs'))).toString().match(/const INSTANCES: &str = r"([\s\S]+?)";/)[1];
 const doc=join(report,'stage.json'),probe=join(report,'INSTANCES.hlsl');
 if(create){
   mkdirSync(report);mkdirSync(dest);
   for(const [rel,h] of next){
     const target=join(dest,rel);
     const b=changes[rel]??read(join(src,rel));
     assert.equal(sha(b),h);
     mkdirSync(dirname(target),{recursive:true});folder(dirname(target));writeFileSync(target,b,{flag:'wx'});
   }
   writeFileSync(doc,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
   writeFileSync(probe,inst,{flag:'wx'});
 }
 folder(report);assert.deepEqual(collect(dest),next);
 assert.deepEqual(JSON.parse(read(doc)),result);
 assert.equal(read(probe).toString(),inst);
 return result;
}
if(import.meta.main){
 assert([3,4].includes(process.argv.length)&&['stage','verify'].includes(process.argv[2]));
 const {output,count}=stage(process.argv[2]==='stage',process.argv[3]??'native');
 console.log(JSON.stringify({output,count}));
}
