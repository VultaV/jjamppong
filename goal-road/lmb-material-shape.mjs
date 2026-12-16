import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync,mkdirSync} from 'node:fs';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {materialKeys,proveMaterial} from './lmb-material.mjs';
import {dxc,lab,checkTools,args,examine} from './lmb-material-compile.mjs';
import {sha} from './shadow-local.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';

export function guarded(src,key,shape){
 const {transformed,id,out,values}=proveMaterial(src,key);
 const lookup='jjam_material_flags['+id+']';
 const target='uint '+out+' = '+lookup+';';
 assert.equal(transformed.split(target).length,2);
 if(shape==='after')return transformed;
 const limit={nonzero:0,pair:1,first4:3}[shape];
 assert(Number.isInteger(limit));
 let alt='uint '+out+';\n';
 for(let n=0;n<=limit;n++)alt+='[branch] if ('+id+' == '+n+'u) { '+out+' = '+values[n]+'u; } else ';
 return transformed.replace(target,alt+'{ '+out+' = '+lookup+'; }');
}
const header='trace_shadow_rays.hlsli';
export function normalizedCalls(ir){
 return ir.split('\n').filter(l=>/^  (?:%\d+ = )?(?:call |atomicrmw )/.test(l))
 .map(l=>l.trim().split(';')[0].replace(/%\d+/g,'%').trim()).filter(l=>!l.includes('@dx.op.annotateHandle('));
}
export function studyShapes(build=false){
 checkTools();
 const rows=[];
 for(const key of materialKeys){
   const name=key+'.compute.hlsl',bin=key+'.compute.dxil',src=read(join(base,'bench-lmb-profile/shaders/replace',name)).toString();
   const original=join(lab,'before',bin);
   const abi=interfaceParts(read(original)),ir=dxc('-dumpbin',original).replaceAll('\r','');
   const a=examine(ir),expected=normalizedCalls(ir);
   for(const slot of ['after','nonzero','pair','first4']){
     const folder=join(lab,slot);
     if(build&&!existsSync(folder))mkdirSync(folder);
     pathCheck(folder);
     const files=[[name,Buffer.from(guarded(src,key,slot))],[header,read(join(lab,'before',header))]];
     for(const [file,data] of files){
       const p=join(folder,file);
       if(build&&!existsSync(p))fresh(p,data);
       assert(read(p).equals(data));
     }
     const out=join(folder,bin);
     if(build&&!existsSync(out))dxc(...args,join(folder,name),'-Fo',out);
     const bytes=read(out);
     assert.deepEqual(interfaceParts(bytes),abi);
     const alt=dxc('-dumpbin',out).replaceAll('\r',''),b=examine(alt),actual=normalizedCalls(alt);
     const same=actual.length===expected.length&&actual.every((v,i)=>v===expected[i]);
     rows.push({key,slot,sha:sha(bytes),same,ops:b.ops-a.ops,branches:b.branches-a.branches,
       calls:b.calls-a.calls,loads:actual.filter(x=>x.includes('rawBufferLoad')).length-expected.filter(x=>x.includes('rawBufferLoad')).length});
   }
 }
 return rows;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['build','verify'].includes(op));
 const rows=studyShapes(op==='build'),path=join(lab,'shapes.json');
 if(op==='build'&&!existsSync(path))fresh(path,JSON.stringify(rows,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(path)),rows);
 for(const r of rows)console.log(r.key.slice(0,4),r.slot,r.same,r.ops,r.branches,r.loads);
}
