// Limit the branch-to-lookup change to an audited set of five complete shaders.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {sha} from './shadow-local.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';

export const lab=join(base,'reports/vram/lmb-material');
const bench=join(base,'bench-lmb-profile');
const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
const tools={
 'dxc.exe':'854d5f29dbbe25b584942855e65d673db3164f7f68e20fb784be9cd747d14814',
 'dxcompiler.dll':'97abd3b3083607dc29cc3f8eae56c39c349b76ee3c20deeb2f66258708e55bd8',
 'dxil.dll':'fda4dde92222ddb8564c3173ce48faa56f7e1c7b46b0b67dada1182ee07a4123'
};
export const args=['-nologo','-T','cs_6_6','-E','main','-HV','2021','-O3','-Qstrip_reflect'];
export const dxc=(...a)=>execFileSync(join(sdk,'dxc.exe'),a,{cwd:sdk,windowsHide:true,shell:false,timeout:90000,maxBuffer:32<<20,encoding:'utf8'});
const header='trace_shadow_rays.hlsli';
import {materialKeys,proveMaterial} from './lmb-material.mjs';

export const selected=Object.freeze(['96ccb14ef981fd85','b0f711280e298008']);
export function checkTools(){
 for(const [file,pin] of Object.entries(tools))assert.equal(sha(readFileSync(join(sdk,file))),pin);
}
export function examine(ir){
 const ops=ir.split('\n').filter(l=>/^  (?:%\d+ = )?(?:call |atomicrmw )/.test(l))
  .map(l=>l.trim().split(';')[0].replace(/%\d+/g,'%').trim());
 const calls=ops.map(l=>l.match(/@([\w.]+)\(|(atomicrmw \w+)/)?.slice(1).find(Boolean));
 assert(ops.length>20&&calls.every(Boolean));
 const normalized=ops.filter(l=>!l.includes('@dx.op.annotateHandle('));
 const threads=ir.match(/; NumThreads=(\S+)/)[1],wave=ir.match(/; WaveSize=(\d+)/)[1];
 assert.equal(threads,'(32,1,1)');assert.equal(wave,'32');
 return {threads,wave,nonMetadata:sha(normalized.join('\n')),rawLoads:ops.filter(l=>l.includes('rawBufferLoad')).length,calls:ops.length,callOrder:sha(calls.join('\n')),operands:sha(ops.join('\n')),
   branches:ir.match(/^  br /gm)?.length??0,ops:ir.match(/^  [^ ;]/gm).length,
   tables:(ir.match(/constant \[32 x i32\]/g)??[]).length};
}
function details(path){
 const bytes=read(path),ir=dxc('-dumpbin',path).replaceAll('\r','');
 return {sha:sha(bytes),bytes:bytes.length,abi:interfaceParts(bytes),...examine(ir)};
}
export function compileStudy(build=false){
 checkTools();verifyCone();
 function dir(p){
   if(build&&!existsSync(p))mkdirSync(p);
   return pathCheck(p);
 }
 function keep(path,bytes){
   if(build&&!existsSync(path))fresh(path,bytes);
   assert(read(path).equals(bytes),path);
 }
 const src=join(bench,'shaders/replace');
 pathCheck(join(base,'reports/vram'));dir(lab);
 const before=dir(join(lab,'before')),after=dir(join(lab,'after'));
 const include=read(join(src,header));
 assert.equal(sha(include),'a252e4c56546cc801889a74ae9b3ff28a84e5d46cf34670668764c5e7de66001');
 for(const d of [before,after])keep(join(d,header),include);
 const rows=[],files=[header];
 for(const key of materialKeys){
   const name=key+'.compute.hlsl',bin=key+'.compute.dxil',source=read(join(src,name));
   const {transformed,...proof}=proveMaterial(source.toString(),key);
   files.push(name,bin);
   keep(join(before,name),source);keep(join(after,name),Buffer.from(transformed));
   const row={key,name,bin,proof};
   for(const [mode,folder] of Object.entries({before,after})){
     const target=join(folder,bin);
     if(build&&!existsSync(target))dxc(...args,join(folder,name),'-Fo',target);
     if(mode==='before')assert(read(target).equals(read(join(variant,bin))),bin);
     row[mode]=details(target);
   }
   const a=row.before,b=row.after;
   for(const field of ['threads','wave','abi'])assert.deepEqual(a[field],b[field],bin+' '+field);
   row.selected=selected.includes(key);
   assert(a.branches>b.branches);
   assert.equal(a.nonMetadata===b.nonMetadata,row.selected);
   if(row.selected){
     assert(a.ops>b.ops&&a.rawLoads===b.rawLoads);
   }else assert(b.rawLoads>a.rawLoads);
   assert.equal(b.tables,a.tables+1);
   rows.push(row);
 }
 for(const d of [before,after])assert.deepEqual(readdirSync(d).sort(),files.sort());
 const result={tools,args,include:sha(include),rows,
   scope:'Selected files match normalized ordered calls excluding handle annotations. SSA numbers ignored. Does not prove equal execution cost or full scene equality.'};
 keep(join(lab,'study.json'),Buffer.from(JSON.stringify(result,null,2)+'\n'));
 return result;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['build','verify'].includes(op));
 for(const {key,before:a,after:b} of compileStudy(op==='build').rows)
   console.log(key,a.ops,b.ops,a.branches,b.branches,b.sha);
}
