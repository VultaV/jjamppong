// Recompile both unmodified and shared consumers with identical SDK inputs.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {flow} from './remat-ir.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
import {transform,pins} from './lmb-hit-share.mjs';

const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
const {tools,args}=JSON.parse(read(join(base,'reports/native2-remat/shadow-local/study.json')));
const dxc=(...a)=>execFileSync(join(sdk,'dxc.exe'),a,{cwd:sdk,windowsHide:true,shell:false,encoding:'utf8',timeout:60000,maxBuffer:32<<20});
const origin=join(base,'bench-lmb-profile/shaders/replace');
export const lab=join(base,'reports/vram/lmb-hit');
const header='trace_shadow_rays.hlsli';
function summarize(file){
 const b=read(file),ir=dxc('-dumpbin',file),{instructions,blocks,afterNonPhi,calls}=flow(ir);
 const subset=Object.entries(calls).filter(([op])=>/rayQuery|[sS]tore|atomic|barrier|[sS]ample|^textureLoad|rawBufferLoad|wave/.test(op));
 assert.equal(calls.rayQuery_TraceRayInline,2);
 return {hash:sha(b),bytes:b.length,abi:interfaceParts(b),instructions,blocks,afterNonPhi,sites:Object.fromEntries(subset.sort())};
}
export function compileStudy(build){
 assert.deepEqual(args,['-nologo','-T','cs_6_6','-E','main','-HV','2021','-O3','-Qstrip_reflect']);
 assert.deepEqual(Object.keys(tools).sort(),['dxc.exe','dxcompiler.dll','dxil.dll']);
 for(const [file,pin] of Object.entries(tools))assert.equal(sha(readFileSync(join(sdk,file))),pin);
 verifyCone();
 const shared=read(join(origin,header));
 assert.equal(sha(shared),'a252e4c56546cc801889a74ae9b3ff28a84e5d46cf34670668764c5e7de66001');
 if(build){pathCheck(join(base,'reports/vram'));mkdirSync(lab)}
 const rows=[];
 for(const name of Object.keys(pins)){
   const bin=name.replace('.hlsl','.dxil');
   const orig=read(join(origin,name));
   const row={name,bin};
   for(const mode of ['before','after']){
     const dir=join(lab,name.split('.')[0]+'-'+mode);
     const source=mode==='before'?orig:transform(name,orig);
     const f=join(dir,name),h=join(dir,header),out=join(dir,bin);
     if(build){
       mkdirSync(dir);fresh(f,source);fresh(h,shared);
       dxc(...args,f,'-Fo',out);
     }
     assert(read(f).equals(source)&&read(h).equals(shared));
     if(mode==='before')assert(read(out).equals(read(join(variant,bin))));
     row[mode]={source:sha(source),...summarize(out)};
   }
   assert.deepEqual(row.before.abi,row.after.abi);
   rows.push(row);
 }
 const info={tools,args,shared:sha(shared),rows},file=join(lab,'compiled.json');
 if(build)fresh(file,JSON.stringify(info,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(file)),info);
 return rows;
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['build','verify'].includes(op));
 for(const r of compileStudy(op==='build')){
   console.log(r.bin);
   for(const k of ['before','after']){
     const {hash,bytes,instructions,blocks,afterNonPhi,sites}=r[k];
     console.log(k,hash,bytes,instructions,blocks,afterNonPhi);
     if(k==='after')console.log(Object.keys({...r.before.sites,...sites}).filter(s=>r.before.sites[s]!==sites[s]).map(s=>[s,r.before.sites[s],sites[s]]));
   }
 }
}
