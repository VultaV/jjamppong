// Replay the actual profile translator against trial 21 input. Only hashes,
// lengths and counters leave the CPU helper. The runtime cache is read-only.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {anchorEnv,profileEngine,profileSource} from './pilot-quality.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {stage} from './water-stage.mjs';
import {sha} from './shadow-local.mjs';
import {program} from './lmb-exact-cache.mjs';
import {priorities} from './lmb-compute-priority.mjs';

const work=join(base,'reports/vram/lmb-profile');
const bench=join(base,'bench-lmb-profile'),deps=join(bench,'target/release/deps');
const inputs='play-lmb/tests/pad-21/cache/pipelines/created-shaders.bin';
const app=join(work,'lmb-sweep.exe');
const recipe=join(work,'sweep-build.json');
const modes=['auto','balanced_sink_remat','no_hoist_remat','remat_only','standard'];
const checked=(p,h)=>{assert.equal(sha(read(p)),h,p);return p};
export {modes,setup};
function setup(){
 const lib=checked(join(deps,'liblarp_shader-dd84e64fdfdaf9fb.rlib'),'e6ea3d5f4ab0c4fa4b8068de3e3993ba99a343fa7b0c4a18580871395e515c69');
 const blake=checked(join(deps,'libblake3-41d9dfde6a50d304.rlib'),'8c67ab89a453308f03fc21f9190ca8c626e41243400c8293fb40c63ea695b10a');
 checked(join(base,inputs),'27c45422e2658dbc8824a032ef71fe285891aebc4730623930f473412506d150');
 const p=priorities();
 assert.deepEqual(p,JSON.parse(read(join(work,'compute-21-26.json'))));
 const rows=p.stable.filter(s=>!s.loaded);
 assert.equal(rows.length,88);
 const names=rows.map(r=>r.hash);
 assert.equal(names.shift(),'39f0e9aeb156a61c');
 names.push('39f0e9aeb156a61c'); // last is the original fixed control
 assert(names.every(x=>/^[0-9a-f]{16}$/.test(x)));
 const file='crates/larp-gpu/src/shader_cache.rs';
 assert.equal(stage(false,'timed-graphics').output,profileSource);
 const ref=join(base,'bench-lmb-zero',file),src=join(bench,file);
 assert(read(src).equals(read(ref)));
 let rust=program();
 const once=(needle,r)=>{assert.equal(rust.split(needle).length,2,needle);rust=rust.replace(needle,()=>r)};
 once(ref,src);
 const start=rust.indexOf('const IDS:');
 const end=rust.indexOf('const CONTROL:');
 assert(start>0&&end>start);
 rust=rust.slice(0,start)+'const IDS: [&str; 88] = '+JSON.stringify(names)+';\n'+rust.slice(end);
 once('play-off/tests/c8e5b03b2452caf7c343/native2-card/cache/pipelines/created-shaders.bin',inputs);
 once('197_231_144','197_204_672');
 once('19_058','19_046');
 once('play-lmb/tests/pad-24/cache/shaders','play-lmb/tests/pad-21/cache/shaders');
 once('"LARP_SHADER_PROFILES", ','');
 once('let mode = env::var("JJAM_LMB_ZERO_PRODUCT")?;',[
   'let profile = env::var("LARP_SHADER_PROFILES").unwrap_or_default();',
   'assert!('+JSON.stringify(modes.map(m=>m==='auto'?'':'*='+m))+'.contains(&profile.as_str()));',
   'let mode = "0".to_string();',
 ].join('\n'));
 once('assert_eq!(mode,"1");','assert_eq!(mode,"0");');
 return {rust,lib,blake,names,rows};
}
function build(s){
 assert(!existsSync(app)&&!existsSync(recipe));
 const cc=join(process.env.USERPROFILE,'.rustup/toolchains/1.98.1-x86_64-pc-windows-msvc/bin/rustc.exe');
 const flags=['--edition=2024','--crate-name','lmb_sweep','-C','target-cpu=x86-64-v3','-C','opt-level=1',
   '-C','lto=thin','-L','dependency='+deps,'--extern','blake3='+s.blake,'--extern','larp_shader='+s.lib,'-o',app,'-'];
 const result=spawnSync(cc,flags,{input:s.rust,cwd:work,windowsHide:true,encoding:'utf8',timeout:180000});
 if(result.status!==0)throw Error(result.stderr||result.error||'compile failed');
 const meta={source:sha(s.rust),helper:sha(read(app)),cc,flags,profileSource};
 fresh(recipe,JSON.stringify(meta,null,2)+'\n');
 console.log(meta.helper);
}
function sweep(s){
 const meta=JSON.parse(read(recipe));
 assert.equal(meta.source,sha(s.rust));checked(app,meta.helper);
 const scan=read(join(work,'sweep-scan.txt')).toString();
 assert(scan.includes(app+' found no threats.')&&scan.includes(meta.helper.toUpperCase())&&scan.trimEnd().endsWith('ExitCode 0'));
 const env=anchorEnv({data:'unused',cache:'unused',frames:'unused',trace:'unused'},{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR},profileEngine);
 const runs={};
 for(const mode of modes){
   const child=spawnSync(app,[],{env:{...env,...(mode==='auto'?{}:{LARP_SHADER_PROFILES:'*='+mode})},cwd:base,timeout:120000,windowsHide:true,encoding:'utf8',maxBuffer:4<<20});
   if(child.status!==0)throw Error(child.stderr||child.error||'translation failed');
   const rows=child.stdout.trim().split(/\r?\n/).map(t=>JSON.parse(t));
   assert.deepEqual(rows.map(r=>r.id),s.names);
   runs[mode]=Object.fromEntries(rows.map(r=>[r.id,r]));
 }
 const measured=s.rows.filter(r=>runs.auto[r.hash].hit);
 const cost=rs=>+rs.reduce((t,r)=>t+r.ms[0],0).toFixed(6);
 const summary=modes.map(mode=>{
   const changed=measured.filter(r=>{
     const a=runs.auto[r.hash],b=runs[mode][r.hash];
     assert(a.build===b.build&&a.container===b.container&&a.stripped===b.stripped);
     if(a.dxil===b.dxil)return false;
     assert(a.key!==b.key&&a.rules!==b.rules);
     return true;
   });
   const smaller=changed.filter(r=>runs[mode][r.hash].bytes<runs.auto[r.hash].bytes);
   return {mode,verified:measured.length,verifiedMs:cost(measured),changed:changed.length,affectedMs:cost(changed),smaller:smaller.length,smallerMs:cost(smaller)};
 });
 assert(measured.some(r=>r.hash==='39f0e9aeb156a61c'));
 return {scope:'DXIL changes in isolated CPU translation. ms denotes original trial 21 time associated with each subset, not time saved. Changed outputs require validation before use. No game or driver settings changed.',
     helper:meta.helper,summary,runs};
}
if(import.meta.main){
 const [cmd,...extra]=process.argv.slice(2);
 assert(!extra.length&&['build','write','verify'].includes(cmd));
 const s=setup();
 if(cmd==='build')build(s);
 else {
    const report=sweep(s),path=join(work,'sweep.json');
    if(cmd==='write')fresh(path,JSON.stringify(report,null,2)+'\n');
    assert.deepEqual(JSON.parse(read(path)),report);
    console.table(report.summary);
 }
}
