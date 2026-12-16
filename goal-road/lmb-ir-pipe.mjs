// The DXC reader works in memory. No shader, disassembly or patched cache is installed.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {setup,modes} from './lmb-profile-sweep.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {anchorEnv,profileEngine,profileSource} from './pilot-quality.mjs';
import {sha} from './shadow-local.mjs';
import {blake3} from './remat-cache.mjs';
export {modes};
export const dir=join(base,'reports/vram/lmb-profile');
const app=join(dir,'lmb-ir.exe'), recipe=join(dir,'ir-build.json');
const obj=join(dir,'lmb-ir-inspect.obj');
const inspector='a3fdc75b13e33d139c67752a0e49864bc4c405a8d7ea7d045fd9b7c79d9d7911';
const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64\\dxcompiler.dll';
function prepare(){
 const s=setup();
 const sweep=read(join(dir,'sweep.json'));
 assert.equal(sha(sweep),'6833736f8e2383ed6c2e1623e05ff913234fce50814843a72a9174b6af13966f');
 const {runs}=JSON.parse(sweep);
 assert.deepEqual(Object.keys(runs),modes);
 for(const m of modes)assert.deepEqual(Object.keys(runs[m]),s.names);
 assert.equal(sha(s.rust),'6ae9fc58a0dc2944530cf92aeadce080ce5eced4f3fd3e072c04a9269db1b39c');
 assert.equal(sha(read(join(base,'goal-fog-lab/inspect.cpp'))),inspector);
 assert.equal(sha(readFileSync(sdk)),'97abd3b3083607dc29cc3f8eae56c39c349b76ee3c20deeb2f66258708e55bd8');
 const object=sha(read(obj));
 const rust=s.rust.replace('fn main() -> Result<()> {',()=>[
    'unsafe extern "C" { fn disassemble(data:*const u8, n:usize, out:*mut u8, limit:usize)->usize; }',
    'fn main() -> Result<()> {',
    'use std::io::{IsTerminal, Write};',
    'assert!(!std::io::stdout().is_terminal());',
    'let mut pipe=std::io::BufWriter::new(std::io::stdout().lock());',
    'let mut buf=vec![0u8; 16<<20];',
 ].join('\n')).replace('let k=key.to_hex();',()=>[
    'let k=key.to_hex();',
    'assert!((32..=400000).contains(&dx.len()));',
    'let n=unsafe{disassemble(dx.as_ptr(),dx.len(),buf.as_mut_ptr(),buf.len())};',
    'assert!((1..=buf.len()).contains(&n));',
    'pipe.write_all(id.as_bytes())?;',
    'pipe.write_all(key.as_bytes())?;',
    'pipe.write_all(&(dx.len() as u32).to_le_bytes())?;',
    'pipe.write_all(&(n as u32).to_le_bytes())?;',
    'pipe.write_all(&dx)?;',
    'pipe.write_all(&buf[..n])?;',
 ].join('\n')).replace('print!("{out}");','pipe.flush()?;');
 assert(rust.includes('pipe.flush()?;')&&rust.includes('unsafe extern'));
 const cc=join(process.env.USERPROFILE,'.rustup/toolchains/1.98.1-x86_64-pc-windows-msvc/bin/rustc.exe');
 const flags=['--edition=2024','--crate-name','lmb_ir','-C','target-cpu=x86-64-v3','-C','opt-level=1','-C','lto=thin','-C','link-arg='+obj,
    '-L','dependency='+join(base,'bench-lmb-profile/target/release/deps'),'--extern','blake3='+s.blake,'--extern','larp_shader='+s.lib,'-o',app,'-'];
 return {rust,runs,rows:s.rows,meta:{source:sha(rust),object,inspector,cc,flags,profileSource}};
}
function build(){
 const {meta,rust}=prepare();
 assert(!existsSync(app)&&!existsSync(recipe));
 const result=spawnSync(meta.cc,meta.flags,{input:rust,cwd:dir,windowsHide:true,encoding:'utf8',timeout:180000});
 if(result.status!==0)throw Error(result.stderr||result.error||'compile failed');
 const helper=sha(read(app));
 fresh(recipe,JSON.stringify({...meta,helper},null,2)+'\n');
 console.log(helper);
}
export function unpack(data,records){
 const rows=new Map();let off=0;
 for(const [id,ref] of Object.entries(records)){
   assert.equal(data.toString('ascii',off,off+16),id);
   assert.equal(data.toString('hex',off+16,off+48),ref.key);
   const bytes=data.readUInt32LE(off+48),len=data.readUInt32LE(off+52);off+=56;
   assert.equal(bytes,ref.bytes);
   assert(bytes>=32&&bytes<=400000&&len>0&&len<=16<<20&&off+bytes+len<=data.length);
   const code=Buffer.from(data.subarray(off,off+bytes));off+=bytes;
   assert.equal(code.readUInt32LE(24),bytes);assert.equal(code.toString('ascii',0,4),'DXBC');
   assert.equal(blake3(code).toString('hex'),ref.dxil);
   const ir=data.toString('utf8',off,off+len).replace(/\0$/,'').replaceAll('\r\n','\n');off+=len;
   assert(ir.includes('define void ')&&!ir.includes('\0'));
   rows.set(id,{code,ir,ref});
 }
 assert.equal(off,data.length);
 return rows;
}
export function pipe(){
 const {meta,runs,rows}=prepare();
 const helper=sha(read(app));
 assert.deepEqual(JSON.parse(read(recipe)),{...meta,helper});
 const scan=read(join(dir,'ir-scan.txt')).toString();
 assert(scan.includes(app+' found no threats.')&&scan.includes(helper.toUpperCase())&&scan.trimEnd().endsWith('ExitCode 0'));
 const env=anchorEnv({data:'unused',cache:'unused',frames:'unused',trace:'unused'},{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR},profileEngine);
 function batch(mode){
   assert(modes.includes(mode));assert.equal(sha(read(app)),helper);
   const r=spawnSync(app,[],{env:{...env,...(mode==='auto'?{}:{LARP_SHADER_PROFILES:'*='+mode})},cwd:base,timeout:180000,windowsHide:true,maxBuffer:220<<20});
   if(r.status!==0)throw Error(r.stderr?.toString().slice(-450)||r.error||'IR error');
   return unpack(r.stdout,runs[mode]);
 }
 return {helper,rows,runs,batch};
}
if(import.meta.main){
 assert.equal(process.argv.length,3);
 if(process.argv[2]==='build')build();
 else {assert.equal(process.argv[2],'check');const out=pipe().batch('auto');
   const ops=new Set(),calls=new Set();
   for(const {ir} of out.values())for(const l of ir.split('\n')){
     const m=/^  (?:%\d+ = )?([a-z]\w*)\b/.exec(l);
     if(m)ops.add(m[1]);
     const f=l.match(/call .+ @dx\.op\.(\w+)/);if(f)calls.add(f[1]);
   }
   console.log(out.size,[...ops].sort().join(' '),[...calls].sort().join(' '));
 }
}
