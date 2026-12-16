// Independent offline DXC verification. Keep all four original packages unchanged.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,mkdirSync,lstatSync,readdirSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pins,transform} from './flag-uint.mjs';
import {transform as visibilityTransform} from './visibility-uint.mjs';
import {fingerprint,verifyCone,variant} from '../goal-cone/variant.mjs';
const root=resolve(import.meta.dirname,'..');
const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
const src=join(root,'bench-shadow','shaders','replace');
const layout=(name)=>{
 assert(name==='flags'||name==='visibility');
 const out=join(root,'reports','atlas',name);
 return {out,base:join(out,'before'),next:join(out,'after'),dst:join(root,'variants',name)};
};
export const flags=layout('flags').dst,visibility=layout('visibility').dst;
const hash=b=>createHash('sha256').update(b).digest('hex');
const sdkHash={
 'dxc.exe':'854d5f29dbbe25b584942855e65d673db3164f7f68e20fb784be9cd747d14814',
 'dxcompiler.dll':'97abd3b3083607dc29cc3f8eae56c39c349b76ee3c20deeb2f66258708e55bd8',
 'dxil.dll':'fda4dde92222ddb8564c3173ce48faa56f7e1c7b46b0b67dada1182ee07a4123',
};
function directory(p) {
 assert(lstatSync(p).isDirectory()&&!lstatSync(p).isSymbolicLink()&&realpathSync.native(p)===p,p);return p;
}
function read(p){
 const s=lstatSync(p);assert(s.nlink===1&&s.isFile()&&!s.isSymbolicLink()&&s.size<64*1024*1024&&realpathSync.native(p)===p,p);
 return readFileSync(p);
}
function run(...args){
 return execFileSync(join(sdk,'dxc.exe'),args,{shell:false,cwd:src,windowsHide:true,maxBuffer:32*1024*1024,encoding:'utf8'});
}
function inventory(p){
 const text=run('-dumpbin',p);
 const count=expr=>[...text.matchAll(expr)].length;
 return {readFloat: count(/call .*?@dx\.op\.textureLoad\.f32\(/g),readUInt: count(/call .*?@dx\.op\.textureLoad\.i32\(/g),
  writeFloat:count(/call .*?@dx\.op\.textureStore\.f32\(/g),writeUInt:count(/call .*?@dx\.op\.textureStore\.i32\(/g),
  waveFirst:count(/call .*?@dx\.op\.waveReadLaneFirst\./g),
  rayQuery:count(/call .*?@dx\.op\.rayQuery_TraceRayInline/g),
  u32:count(/resource: RWTexture2D<U32>/g)};
}
function compile(dir,file,bytes,create){
 const source=join(dir,file),bin=join(dir,file.replace(/hlsl$/,'dxil'));
 if(create){
  writeFileSync(source,bytes,{flag:'wx'});assert(!existsSync(bin));
  run('-nologo','-T','cs_6_6','-E','main','-HV','2021','-O3','-Qstrip_reflect','-I',src,source,'-Fo',bin);
 }
 assert(read(source).equals(bytes));
 const payload=read(bin);
 assert(payload.toString('ascii',0,4)==='DXBC'&&payload.readUInt32LE(24)===payload.length);
 return {source:hash(bytes),sha:hash(payload),fnv:fingerprint(payload),size:payload.length,...inventory(bin)};
}
function validation(create,kind){
 const {out,base,next}=layout(kind);
 const second=kind==='visibility';
 if(second)assert.equal(verifyFlags().review,'b64da858b13263b8c411269393034a5185f2bb7c82876381bf4d96b52a5ee61f');
 for(const [name,sha] of Object.entries(sdkHash))assert.equal(hash(readFileSync(join(sdk,name))),sha);
 for(const d of [root,src,join(root,'reports','atlas')])directory(d);
 if(create){mkdirSync(out);mkdirSync(base);mkdirSync(next)}
 for(const d of [out,base,next])directory(d);
 verifyCone();
 const rows=[];
 for(const name of Object.keys(pins)){
  const source=read(join(src,name)),bin=name.replace(/hlsl$/,'dxil');
  const step=transform(name,source);
  const before=compile(base,name,second?step:source,create);
  const after=compile(next,name,second?visibilityTransform(name,step):step,create);
  assert.equal(before.sha,hash(read(join(second?flags:variant,bin))),'Baseline is not reproducible: '+name);
  rows.push({name:bin,before,after});
 }
 for(const {name,before:a,after:b} of rows){
  const ctx=JSON.stringify({name,a,b});
  assert(a.fnv!==b.fnv&&a.sha!==b.sha&&a.rayQuery>0&&a.rayQuery===b.rayQuery&&a.waveFirst===b.waveFirst,ctx);
  if(second){
   const n=['0e64','96cc'].includes(name.slice(0,4))?8:4;
   assert(a.readFloat===b.readFloat&&a.readUInt===3&&b.readUInt===3&&a.writeFloat-b.writeFloat===n&&b.writeUInt-a.writeUInt===n,ctx);
  }else assert(a.readFloat-b.readFloat===3&&b.readUInt-a.readUInt===3&&a.writeFloat-b.writeFloat===4&&b.writeUInt-a.writeUInt===4,ctx);
 }
 return rows;
}
export function verifyFlags(stage=false,kind='flags'){
 const {out,next,dst:flags}=layout(kind);
 const rows=validation(false,kind);
 const receipt=read(join(out,'review.json'));
 assert.deepEqual(JSON.parse(receipt),rows);
 const originals=readdirSync(variant).sort();
 assert.equal(originals.length,195);
 directory(join(root,'variants'));
 if(stage)mkdirSync(flags);
 directory(flags);
 const h=createHash('sha256');
 for(const n of originals){
  const candidate=rows.find(v=>v.name===n);
  const data=read(join(candidate?next:variant,n));
  if(candidate)assert.equal(hash(data),candidate.after.sha);
  const dest=join(flags,n);
  if(stage)writeFileSync(dest,data,{flag:'wx'});
  assert(data.equals(read(dest)));h.update(n+' '+hash(data)+'\n');
 }
 assert.deepEqual(readdirSync(flags).sort(),originals);
 return {count:originals.length,changed:rows.length,digest:h.digest('hex'),review:hash(receipt)};
}
// Compile only into an isolated report directory. No staging entry point.
export function compareOffline96cc(study,create=false){
 const name='96ccb14ef981fd85.compute.hlsl';
 const {out,next}=layout('visibility');
 assert.equal(verifyFlags(false,'visibility').review,'363e51703e8c5b76629c8189902087a3426cb949bf1f2397ec5f5bc95bfbb58c');
 const original=read(join(next,name));
 const record=study(original);
 assert.equal(record.deploymentAllowed,false);
 assert.equal(hash(original),record.sourceSha256);
 const revised=Buffer.from(record.candidate);
 assert.equal(hash(revised),record.candidateSha256);
 const d=join(out,'offline-address');
 if(create)mkdirSync(d);
 directory(d);
 const get=(label,bytes)=>{
   const folder=join(d,label);
   if(create)mkdirSync(folder);
   directory(folder);
   const info=compile(folder,name,bytes,create);
   const text=run('-dumpbin',join(folder,name.replace(/hlsl$/,'dxil')));
   const count=re=>[...text.matchAll(re)].length;
   return {...info,rawBufferLoads:count(/call .*?@dx\.op\.rawBufferLoad\./g),div:count(/ = fdiv /g),
     mul64:count(/ = mul [^\n]*?i64 /g),heapHandles:count(/call .*?@dx\.op\.createHandleFromHeap/g)};
 };
 const before=get('original',original),after=get('candidate',revised);
 assert.equal(before.sha,hash(read(join(next,name.replace(/hlsl$/,'dxil')))));
 for(const key of ['readFloat','readUInt','writeFloat','writeUInt','rayQuery','u32'])assert.equal(before[key],after[key],key);
 const payload={before,after,deploymentAllowed:false,conditions:record.conditions,
   scope:'Unexecuted whole-shader DXIL instruction counts. Not GPU work, pixel equivalence or speed.'};
 const path=join(d,'study.json');
 if(create)writeFileSync(path,JSON.stringify(payload,null,2)+'\n',{flag:'wx'});
 assert.deepEqual(JSON.parse(read(path)),payload);
 return payload;
}
if(import.meta.main){
 const args=process.argv.slice(2);
 const kind=args[0]==='--visibility'?(args.shift(),'visibility'):'flags';
 const {out}=layout(kind);
 assert(args.length<=1);
 if(args[0]==='--build'||args[0]==='--review'){
  const rows=validation(args[0]==='--build',kind);
  writeFileSync(join(out,'review.json'),JSON.stringify(rows,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(rows));
 }else{
  assert(!args.length||args[0]==='--stage');
  console.log(JSON.stringify(verifyFlags(args[0]==='--stage',kind)));
 }
}
