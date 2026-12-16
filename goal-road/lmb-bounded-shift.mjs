// Offline only. Prove bounds for the exact local raw SRV sites before changing
// their address math. Leave every UAV path and the RT structure test intact.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {sha} from './shadow-local.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';

export const lab=join(base,'reports/vram/lmb-bounded-shift');
const bench=join(base,'bench-lmb-profile');
const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
const tools={
 'dxc.exe':'854d5f29dbbe25b584942855e65d673db3164f7f68e20fb784be9cd747d14814',
 'dxcompiler.dll':'97abd3b3083607dc29cc3f8eae56c39c349b76ee3c20deeb2f66258708e55bd8',
 'dxil.dll':'fda4dde92222ddb8564c3173ce48faa56f7e1c7b46b0b67dada1182ee07a4123'
};
const args=['-nologo','-T','cs_6_6','-E','main','-HV','2021','-O3','-Qstrip_reflect'];
const dxc=(...a)=>execFileSync(join(sdk,'dxc.exe'),a,{cwd:sdk,windowsHide:true,shell:false,timeout:90000,maxBuffer:32<<20,encoding:'utf8'});
const header='trace_shadow_rays.hlsli';
const pins={
 [header]:['a252e4c56546cc801889a74ae9b3ff28a84e5d46cf34670668764c5e7de66001',33],
 '002e93a6cc2aa355.compute.hlsl':['deeaa1911ed771cedf4bbec7a76e98575ae7387683f3b791b87b83456b272fb4',117],
 '96ccb14ef981fd85.compute.hlsl':['93701b1474ccc83bcf36edb51e6eaa15041262b7e8265a1085a61d7f227e29a7',171],
 '0e64f14fae060d04.compute.hlsl':['27699d7e98ff5402998579873bfacc4ce0dc4bb46a3fcbaf91211ef9dcb96e6e',135]
};
// descriptor/host.rs raw_window returns start%16 at dword alignment. Copies
// carry the slot's shift. The other writes are zero or SHIFT_STRUCTURE (0x80).
// write_shift stores a full dword, so pin the producers, not just its u8 cache.
const host={
 'larp-gpu/src/descriptor/host.rs':'8a055f065300bca75bffae97ce2b4b00a752929b7cbdeb6bb4f2a08026cb92e1',
 'larp-gpu/src/descriptor/stage.rs':'c09e0f559b51e5f062ebc4bd7541c9e282e0028a0491088f0c29399003e36f43',
 'larp-gpu/src/draw.rs':'9d7ff8288f52eca13960a5d180ebeb96c2595be44072780ca425851c732d1161',
 'larp-gpu/src/shader_replace.rs':'3a77dfe2bd3c32fa9ef87264b35880520607b8c14199ce0b866bc508e89cecba',
 'larp-shader/src/emit/shader.rs':'a06bd728be5437de6adc61a9f10383e2e0d52257744be585ff35e5342e8c8a13'
};
const shifts=[0,4,8,12,128],cap=2147483584;
// A new build must be reviewed independently if these change.
const outputs={
 '002e93a6cc2aa355.compute.dxil':'fbde0a9f615e02943e355301e9020164350314dcdc2323c020fbcb7818d361e4',
 '96ccb14ef981fd85.compute.dxil':'4557f63b79e954c2281fce1b622f9c2f14913ff618c9811338076cfe108fbb31',
 '0e64f14fae060d04.compute.dxil':'2219f80ffc10be102d03d57a813cf10d6e6854e5943fe34de616c2b1bb0ac6e7'
};

// Accept only the pinned generator's three address forms. min() bounds even
// a wrapped inner uint expression. Resolve single-definition dword temporaries.
export function upperBound(expr,defs){
 if(/^\d+u$/.test(expr))return Number(expr.slice(0,-1));
 const m=/^\((.+) >> 2u\) \* 4(?: \+ 0)?$/.exec(expr);
 if(m){
   const v=defs.get(m[1])??m[1];
   assert(/^min\(.+, 2147483584u\)$/.test(v),'unbounded byte offset');
   return cap;
 }
 const d=/^(?:(_\d+)|\((_\d+) \+ ([12])u\)) \* 4(?: \+ 0)?$/.exec(expr);
 assert(d&&/^min\(.+, 2147483584u\) >> 2u$/.test(defs.get(d[1]??d[2])),'unbounded dword offset');
 return cap+4*Number(d[3]??0);
}
export function transform(name,bytes){
 assert(Object.hasOwn(pins,name)&&sha(bytes)===pins[name][0],'unexpected source');
 const src=bytes.toString(),shared=name===header,defs=new Map();
 for(const [,id,v] of src.matchAll(/\buint (_\d+) = (min\([^;\r\n]+, 2147483584u\)(?: >> 2u)?);/g)){
   assert(!defs.has(id));defs.set(id,v);
 }
 const sites=shared?/\bshadow_rays_shift_off\((records_shift|palette_shift|shift_11832|shift_11938), /g:
   /\bheap_srv_raw\((?:NonUniformResourceIndex\((_\d+)\)|(_\d+))\)\.Load<uint>\(shifted\((_\d+), /g;
 let count=0,max=0;
 let out=src.replace(sites,(...a)=>{
   if(!shared)assert.equal(a[1]??a[2],a[3]);
   const begin=a.at(-2)+a[0].length;
   let end=begin,depth=1;
   for(;end<src.length&&depth;end++){
     if(src[end]==='(')depth++;
     if(src[end]===')')depth--;
   }
   assert.equal(depth,0);
   max=Math.max(max,upperBound(src.slice(begin,end-1),defs));count++;
   return shared?a[0].replace('shadow_rays_shift_off','bounded_srv_off'):a[0].replace('shifted(','shifted_srv(');
 });
 assert.equal(count,pins[name][1]);
 assert(max+Math.max(...shifts)<2**32);
 if(shared){
   for(const sym of ['records_shift','palette_shift','shift_11832','shift_11938'])
     assert(src.includes('uint '+sym+' = shadow_rays_view_shift('));
   const loc='uint shifted(uint slot, uint off)';
   assert(out.includes(loc));
   out=out.replace(loc,'uint bounded_srv_off(uint s, uint off) { return off + s; }\n'+
     'uint shifted_srv(uint slot, uint off) { return bounded_srv_off(shadow_rays_view_shift(slot), off); }\n'+loc);
 }else{
   const uavs=s=>s.split('\n').filter(line=>line.includes('shifted(')&&line.includes('heap_uav_raw('));
   assert.deepEqual(uavs(src),uavs(out));
   assert.equal(uavs(out).length,7);
   assert.equal(out.match(/\bshifted\(/g).length,7);
 }
 return {bytes:Buffer.from(out),count,max};
}
function inspect(path){
 const b=read(path),ir=dxc('-dumpbin',path).replaceAll('\r','');
 assert(ir.includes('; WaveSize=32')&&ir.includes('; NumThreads=(32,1,1)'));
 const ops=[...ir.matchAll(/(?:@dx\.op\.[^\n;]+|atomicrmw [^\n;]+)/g)].map(m=>m[0].replace(/%\d+/g,'%').trim());
 const guards=[...ir.matchAll(/  (%\d+) = add i32 (%\d+), (%\d+)\n  (%\d+) = icmp ult i32 \1, (?:\2|\3)\n  (%\d+) = select i1 \4, i32 (?:\2|\3), i32 \1\b/g)].length;
 return {sha:sha(b),bytes:b.length,abi:interfaceParts(b),lines:ir.match(/^  [^ ;]/gm).length,
   guards,opSignature:sha(ops.join('\n')),branches:ir.match(/^  br /gm).length};
}
export function compileStudy(build=false){
 assert.equal(typeof build,'boolean');
 for(const [file,pin] of Object.entries(tools))assert.equal(sha(readFileSync(join(sdk,file))),pin);
 for(const [f,pin] of Object.entries(host))assert.equal(sha(read(join(bench,'crates',f))),pin);
 verifyCone();
 function dir(p){
   if(build&&!existsSync(p))mkdirSync(p);
   return pathCheck(p);
 }
 function keep(path,bytes){
   if(build&&!existsSync(path))fresh(path,bytes);
   assert(read(path).equals(bytes),path);
 }
 pathCheck(join(base,'reports/vram'));dir(lab);
 const before=dir(join(lab,'before')),after=dir(join(lab,'after')),rows=[],proof={};
 for(const name of Object.keys(pins)){
   const src=read(join(bench,'shaders/replace',name)),{bytes,count,max}=transform(name,src);
   keep(join(before,name),src);keep(join(after,name),bytes);
   proof[name]={source:sha(src),candidate:sha(bytes),count,max};
 }
 const names=Object.keys(pins).slice(1),files=[...Object.keys(pins),...names.map(n=>n.replace('.hlsl','.dxil'))].sort();
 for(const folder of [before,after])assert(readdirSync(folder).every(f=>files.includes(f)));
 for(const name of names){
   const bin=name.replace('.hlsl','.dxil'),row={name,bin};
   for(const [mode,folder] of Object.entries({before,after})){
     const out=join(folder,bin);
     if(build&&!existsSync(out))dxc(...args,join(folder,name),'-Fo',out);
     if(mode==='before')assert(read(out).equals(read(join(variant,bin))));
     else assert.equal(sha(read(out)),outputs[bin]);
     row[mode]=inspect(out);
   }
   for(const k of ['abi','opSignature','branches'])assert.deepEqual(row.after[k],row.before[k],bin+' '+k);
   assert(row.after.lines<row.before.lines&&row.after.guards<row.before.guards);
   rows.push(row);
 }
 const report={tools,args,host,shifts,proof,rows,
   limits:'Pinned host shift values and valid SRV slots only. Static DXIL counts and normalized operations do not establish GPU timing or pixel equivalence.'};
 keep(join(lab,'study.json'),Buffer.from(JSON.stringify(report,null,2)+'\n'));
 return report;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['build','verify'].includes(op));
 const {rows}=compileStudy(op==='build');
 for(const {bin,before,after} of rows)console.log(bin,before.lines,after.lines,before.guards,after.guards,after.sha);
}
