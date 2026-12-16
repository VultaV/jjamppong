// Match a pinned dual-resolution timing audit against the two already
// verified LMB source archives. Only source text enters this isolated lab.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readdirSync,readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {inflateRawSync} from 'node:zlib';
import {base,read,pathCheck,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
const dir=join(base,'reports/vram/lmb-compare'),lab=join(dir,'passes-29-32');
const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
const pins={'dxc.exe':'854d5f29dbbe25b584942855e65d673db3164f7f68e20fb784be9cd747d14814',
 'dxcompiler.dll':'97abd3b3083607dc29cc3f8eae56c39c349b76ee3c20deeb2f66258708e55bd8',
 'dxil.dll':'fda4dde92222ddb8564c3173ce48faa56f7e1c7b46b0b67dada1182ee07a4123'};
const load=(file,digest)=>{const raw=read(file);assert.equal(sha(raw),digest);return raw};
// This reader is purpose-built for the two pinned archives. No arbitrary path,
// invocation of upstream scripts, archive extraction or nested ZIPs.
export function inventory(v){return fromArchive(v,'/shaders/replace/');}
export function launcherPresets(v){return fromArchive(v,'/packaging/frontier-launcher/bin/presets/launcher/');}
function fromArchive(v,scope){
 const name='larp-more-better-'+v.version+'-source-'+v.tag;
 const zip=load(join(dir,name+'.zip'),v.digest);
 const prefix=name+scope,files=new Map();
 let offset=0;
 while(zip.readUInt32LE(offset)===0x04034b50){
   const u=n=>zip.readUInt16LE(offset+n),i=n=>zip.readUInt32LE(offset+n);
   assert.equal(u(6)&9,0);
   const entry=zip.toString('utf8',offset+30,offset+30+u(26));
   const start=offset+30+u(26)+u(28),end=start+i(18);
   assert(end<=zip.length);
   if(entry.startsWith(prefix)&&!entry.endsWith('/')){
     const file=entry.slice(prefix.length);
     assert(!files.has(file)&&i(22)<4*1024*1024);
     const slice=zip.subarray(start,end);
     assert([0,8].includes(u(8)));
     const b=u(8)===0?slice:inflateRawSync(slice,{maxOutputLength:4<<20});
     assert.equal(b.length,i(22));
     files.set(file,b);
   }
   offset=end;
 }
 assert.equal(zip.readUInt32LE(offset),0x02014b50);
 return files;
}
const binary=key=>key.split('.').reverse().join('.');
const sameText=(a,b)=>a.toString().replaceAll('\r\n','\n')===b.toString().replaceAll('\r\n','\n');
function identify(row,local,a,b,cone){
 const stem=binary(row.key),file=stem+'.hlsl';
 return {key:row.key,quality:row.quality,native:row.native,delta:row.delta,
   cone:cone.has(stem+'.dxil'),source:local.has(file),
   v051:a.has(file)?sha(a.get(file)):null,v052:b.has(file)?sha(b.get(file)):null,
   sameEntryText:b.has(file)&&local.has(file)?sameText(local.get(file),b.get(file)):null};
}
const total=(rows,k)=>+rows.reduce((a,r)=>a+r[k],0).toFixed(6);
const dxc=(args)=>execFileSync(join(sdk,'dxc.exe'),args,{encoding:'utf8',shell:false,cwd:sdk,windowsHide:true,timeout:60000,maxBuffer:16<<20});
function fileSet(name,bytes,create){
 assert(/^[a-zA-Z0-9_.-]+$/.test(name)&&!name.includes('..'));
 const file=join(lab,name);
 if(create)fresh(file,bytes);
 assert.deepEqual(read(file),bytes);
}
export function analyze(build=false){
 const versions=JSON.parse(load(join(dir,'source-audit.json'),'60692509d0d8040672c2ede567b002cf106d4ccd7c23447d87f8b96f368f94b6')).versions;
 const timed=load(join(base,'reports/vram/lmb-native-profile/cost-29-32.json'),'cb9d80d488cb2dc8fdeed4c64fb79e7f1f1ee85da753ed20d70a0c2038655a14');
 const {passes}=JSON.parse(timed);
 const [a,b]=versions.map(inventory);
 const localDir=join(base,'bench-lmb-profile/shaders/replace');
 const local=new Map(readdirSync(localDir,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>[f.name,read(join(localDir,f.name))]));
 verifyCone();
 const cone=new Set(readdirSync(pathCheck(variant)));
 const all=passes.map(p=>identify(p,local,a,b,cone));
 const missing=all.filter(p=>!p.cone&&!p.source&&p.v052);
 const headers=['view_heap_layout.hlsli','composite_finite.hlsli'];
 const picked=missing.map(p=>binary(p.key)+'.hlsl');
 assert.equal(picked.length,7);
 assert(picked.every(f=>/^[0-9a-f]{16}\.(compute|pixel)\.hlsl$/.test(f)));
 for(const [name,digest] of Object.entries(pins))assert.equal(sha(readFileSync(join(sdk,name))),digest);
 for(const f of [...headers,...picked]){
   for(const match of b.get(f).toString().matchAll(/^\s*#\s*include\s+(.+)$/gm))assert(headers.some(h=>match[1].trim()==='"'+h+'"'),match[1]);
 }
 if(build)mkdirSync(lab);
 pathCheck(lab);
 for(const f of [...headers,...picked])fileSet(f,b.get(f),build);
 fileSet('LICENSE',read(join(dir,'42e1644/LICENSE')),build);
 const candidates=missing.map(p=>{
   const stem=binary(p.key),name=stem+'.hlsl',out=join(lab,stem+'.dxil');
   const args=['-nologo','-T',stem.endsWith('.compute')?'cs_6_6':'ps_6_6','-E','main','-HV','2021','-O3','-Qstrip_reflect'];
   if(build)dxc([...args,join(lab,name),'-Fo',out]);
   const bytes=read(out),assembly=dxc(['-dumpbin',out]);
   const calls={};
   for(const [,op] of assembly.matchAll(/\bcall\b[^\n]*?@dx\.op\.([^(]+)\(/g))calls[op]=(calls[op]??0)+1;
   return {...p,name,args,size:bytes.length,binary:sha(bytes),interface:interfaceParts(bytes),calls,
     sidecars:[...b.keys()].filter(f=>f.startsWith(stem+'.')&&f!==name)};
 });
 const members=[...new Set([...a.keys(),...b.keys()])].sort();
 const changed=members.filter(f=>!a.has(f)||!b.has(f)||!a.get(f).equals(b.get(f)));
 const info={schema:1,versions,sourceRoot:'shaders/replace/',costHash:sha(timed),zipEntries:[a.size,b.size],changed,
   tools:pins,headers:headers.map(f=>({file:f,hash:sha(b.get(f)),sameAsLocal:local.has(f)?sameText(local.get(f),b.get(f)):null})),
   measured:all.length,lmb051:all.filter(x=>x.v051).length,lmb052:all.filter(x=>x.v052).length,
   candidates,count:missing.length,groupMs:{quality:total(missing,'quality'),native:total(missing,'native')},all,
   scope:'Exact stage+hash, plain HLSL entry file only. Includes, generated code, sidecars and enabled options may differ. Last-stage GPU time includes the whole draw. Source presence or offline DXC success does not prove binding compatibility, image quality, execution or savings.'};
 const f=join(lab,'intake.json');
 if(build)fresh(f,JSON.stringify(info,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(f)),info);
 return info;
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['build','verify'].includes(op));
 const {all,candidates,...brief}=analyze(op==='build');
 console.log(JSON.stringify(brief));
 console.table(candidates.map(({key,quality,native,sidecars,size})=>({key,quality,native,sidecars:sidecars.length,size})));
}

