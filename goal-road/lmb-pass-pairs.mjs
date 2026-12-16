// Compile both source families under one SM 6.6 compiler. These binaries
// cannot be selected by the game. Keep flags and headers under audit.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,mkdirSync,existsSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {base,read,pathCheck,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {variant} from '../goal-cone/variant.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
import {analyze,inventory} from './lmb-pass-intake.mjs';
const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
const lab=join(base,'reports/vram/lmb-compare/passes-29-32');
const orig=join(base,'bench-lmb-profile/shaders/replace');
const dxc=(args)=>execFileSync(join(sdk,'dxc.exe'),args,{encoding:'utf8',shell:false,cwd:sdk,windowsHide:true,timeout:90000,maxBuffer:64<<20});
function dependencies(names,input){
 const picked=new Set(names);
 for(const name of picked){
   assert(/^[a-z0-9_.-]+$/i.test(name)&&!name.includes('..'));
   const b=input(name);
   for(const line of b.toString().split(/\r?\n/)){
     if(/^\s*#\s*include\b/.test(line)){
       const m=/^\s*#\s*include\s*"([a-z0-9_.-]+)"\s*$/i.exec(line);
       assert(m,line);picked.add(m[1]);
     }
   }
 }
 return [...picked].sort();
}
function pinned(file,b,create){
 if(create&&!existsSync(file))fresh(file,b);
 assert.deepEqual(read(file),b);
}
export function analyzeBinary(path){
 const b=read(path),ir=dxc(['-dumpbin',path]);
 const lines=ir.split(/\r?\n/),calls={};
 for(const [,op] of ir.matchAll(/\bcall\b[^\n]*?@dx\.op\.([^(]+)\(/g))calls[op]=(calls[op]??0)+1;
 const body=lines.filter(l=>/^  [^ ;]/.test(l)).map(l=>l.split(';')[0].trimEnd());
 assert(body.length>3);
 return {bytes:b.length,sha:sha(b),abi:interfaceParts(b),calls,lines:body.length,bodyHash:sha(body.join('\n'))};
}
// Keep isolated compute experiments under the report tree. Always pin the
// compiler and libraries, including when resuming an interrupted build.
export function compileShadowTrial(folder, tools, build){
 const trial=join(lab,'wave8');
 assert.equal(folder,trial);
 pathCheck(trial);
 for(const k of ['dxc.exe','dxcompiler.dll','dxil.dll'])
   assert.equal(sha(readFileSync(join(sdk,k))),tools[k]);
 const src=join(trial,'shadow.hlsl'),bin=join(trial,'shadow.dxil');
 pathCheck(src,false);
 if(build&&!existsSync(bin))dxc(['-nologo','-T','cs_6_6','-E','main','-HV','2021','-O3','-Qstrip_reflect',src,'-Fo',bin]);
 const ir=dxc(['-dumpbin',pathCheck(bin,false)]);
 assert(ir.includes('; NumThreads=(32,1,1)')&&ir.includes('; WaveSize=32'));
 const guard=/(%\d+) = call i32 @dx\.op\.waveAllOp\(i32 135, i1 true\)[^\n]*\n\s*(%\d+) = icmp eq i32 \1, 32(?:\r?\n  %\d+ = (?:icmp|select|fcmp|fptoui) [^\r\n]+){0,20}\s+br i1 \2, label %(\d+), label %(\d+)/.exec(ir);
 assert(guard,'missing full-wave branch');
 const fast=ir.indexOf('; <label>:'+guard[3]+' '),slow=ir.indexOf('; <label>:'+guard[4]+' ');
 assert(fast>guard.index&&slow>fast);
 assert.equal(ir.slice(fast,slow).match(/@dx\.op\.waveReadLaneAt\.i32/g)?.length,18);
 assert(!ir.slice(fast,slow).includes('atomicrmw'));
 assert.equal(ir.slice(slow,ir.indexOf('; <label>:',slow+1)).match(/atomicrmw/g)?.length,6);
 // Resource atomicBinOp is distinct from atomic operations on groupshared data.
 assert.deepEqual([...ir.matchAll(/atomicrmw (\w+) i32 addrspace\(3\)/g)].map(m=>m[1]),['umin','umax','add','add','umin','umax']);
 return analyzeBinary(bin);
}
export function studyPairs(build){
 const {versions,tools,all}=analyze();
 for(const [k,h] of Object.entries(tools))assert.equal(sha(readFileSync(join(sdk,k))),h);
 const archive=inventory(versions[1]),names=all.filter(r=>r.source&&r.v052).map(r=>r.key.split('.').reverse().join('.')+'.hlsl');
 const flags=['-E','main','-HV','2021','-O3','-Qstrip_reflect'];
 const sources={};
 for(const what of ['local','upstream']){
   const get=what==='local'?n=>read(join(orig,n)):n=>archive.get(n);
   const files=dependencies(names,get),dir=join(lab,what);
   if(build&&!existsSync(dir))mkdirSync(dir);
   pathCheck(dir);
   sources[what]=Object.fromEntries(files.map(f=>{
     const b=get(f);pinned(join(dir,f),b,build);
     return [f,sha(b)];
   }));
   const allowed=new Set([...files,...names.map(f=>f.replace('.hlsl','.dxil'))]);
   assert(readdirSync(dir).every(f=>allowed.has(f)));
 }
 const results=[];
 for(const name of names){
   const stem=name.slice(0,-5),key=stem.split('.').reverse().join('.');
   const {quality,native}=all.find(p=>p.key===key);
   const row={key,quality,native,name};
   for(const what of ['local','upstream']){
     const dir=join(lab,what),bin=join(dir,stem+'.dxil'),target=name.endsWith('.compute.hlsl')?'cs_6_6':'ps_6_6';
     if(build&&!existsSync(bin))dxc(['-nologo','-T',target,...flags,join(dir,name),'-Fo',bin]);
     row[what]=analyzeBinary(bin);
   }
   const a=row.local,b=row.upstream,path=join(variant,stem+'.dxil');
   const active=existsSync(path)?read(path):null;
   results.push({...row,cone:active?sha(active):null,localMatchesCone:active?sha(active)===a.sha:null,
     sameBinary:a.sha===b.sha,sameBody:a.bodyHash===b.bodyHash,sameAbi:isDeepStrictEqual(a.abi,b.abi),
     sameCalls:isDeepStrictEqual(a.calls,b.calls),lineDelta:b.lines-a.lines});
 }
 const data={flags,tools,sources,results,scope:'Static DXC observations. Identical container interface chunks do not certify semantics, heap layout, descriptors or runtime safety. IR lines are not GPU time. Baseline compiler output may differ from installed cone or generated programs.'};
 const file=join(lab,'pairs.json');
 pinned(file,Buffer.from(JSON.stringify(data,null,2)+'\n'),build);
 return data;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);assert(!rest.length&&['build','verify'].includes(op));
 const {results}=studyPairs(op==='build');
 for(const x of results)console.log(x.key,x.localMatchesCone,x.sameAbi,x.sameBinary,x.sameCalls,x.lineDelta);
}

