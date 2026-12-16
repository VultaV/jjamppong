// Three-way offline dispatch comparison. No game launch, patch, or driver settings.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
import {probe,inspectProbe} from './lmb-mask-probe.mjs';

const dir=join(base,'reports/vram'),lab=join(dir,'lmb-mask'),out=join(lab,'three-way');
const pairDir=join(dir,'lmb-compare/passes-29-32'),key='b1eb5db361c10621.compute';
const exe=join(lab,'check-mask.exe'),agility=join(lab,'D3D12/D3D12Core.dll');
const files={stock:join(dir,'lmb-mask-cut/before.dxil'),lmb:join(pairDir,'upstream',key+'.dxil'),cut:join(dir,'lmb-mask-cut/after.dxil')};
const schedule=[['stock','lmb'],['lmb','cut'],['cut','stock'],['lmb','stock'],['cut','lmb'],['stock','cut']];
const driver='32.0.32029.2010';
const json=f=>JSON.parse(read(f));
const toFile=(name,data)=>fresh(join(out,name),JSON.stringify(data,null,2)+'\n');
function pinned(){
 const original=probe(),luid=original.adapter.luid;
 const telemetry=JSON.parse(read(join(dir,'lmb-profile/memory-37.ndjson')).toString().replace(/^\uFEFF/,'').split(/\r?\n/)[0]);
 assert.equal(telemetry.gpuInstance.toLowerCase(),'pid_29744_luid_0x'+luid.slice(0,8)+'_0x'+luid.slice(8)+'_phys_0');
 const analysis=json(join(pairDir,'pairs.json'));
 const [pair]=analysis.results.filter(r=>r.name===key+'.hlsl');
 const upstream=sha(read(join(pairDir,'upstream',key+'.hlsl')));
 assert.equal(upstream,'76c07e1d238ea61f68ff32247442c6963ef0d3e7338304ef4276097edecf6cd5');
 assert.equal(analysis.sources.upstream[key+'.hlsl'],upstream);
 const intake=json(join(pairDir,'intake.json'));
 const [match]=intake.all.filter(r=>r.key==='compute.b1eb5db361c10621');
 assert.deepEqual(intake.versions.map(v=>v.tag),['09feacd','42e1644']);
 assert.equal(match.v051,upstream);assert.equal(match.v052,upstream);
 const digests=Object.fromEntries(Object.entries(files).map(([k,p])=>[k,sha(read(p))]));
 assert.deepEqual(digests,{
   stock:'6ef6a2abfaaa9de4b3ab5044cc8d1fdc6829ebaee6ecfd4d8349aedd02a19bce',
   lmb:'062043d8b1f1f76e8bc1237ae080eed73e7bd8732a1797afe76052b3d16a1c9e',
   cut:'7c19b30faf2567c8eb221e66b22fd62b08feb422e88cb57eaa4856a7ba610168'});
 assert.equal(pair.local.sha,digests.stock);assert.equal(pair.upstream.sha,digests.lmb);
 for(const file of Object.values(files))assert.deepEqual(interfaceParts(read(file)),interfaceParts(read(files.stock)));
 const core=sha(read(agility));
 assert.equal(core,'70a6d47d335b4a15180544c01a35b84474522a369dc582d85fe057313a3aeaa0');
 return {exe,program:original.provenance.exe,core,upstream,files,digests,luid,driver};
}
function run(){
 const meta=pinned();
 const check=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
   "$ErrorActionPreference='Stop'; if(Get-Process -Name Jjamppong,larp,vodka -ErrorAction SilentlyContinue){throw 'busy'}; (Get-CimInstance Win32_VideoController | Where-Object Name -eq 'AMD Radeon RX 9070 XT').DriverVersion"],
   {windowsHide:true,encoding:'utf8',timeout:15000});
 assert.equal(check.status,0);assert.equal(check.stdout.trim(),driver);
 mkdirSync(out);
 toFile('before.json',meta);
 for(const [a,b] of schedule){
   assert.deepEqual(pinned(),meta);
   const name=a+'-'+b,args=[meta.luid,files[a],files[b]];
   const start=new Date().toISOString();
   const r=spawnSync(exe,args,{cwd:lab,windowsHide:true,timeout:60000});
   const end=new Date().toISOString();
   fresh(join(out,name+'.ndjson'),r.stdout);
   toFile(name+'.json',{a,b,start,end,args,raw:sha(r.stdout),code:r.status,stderr:r.stderr.toString()});
   assert.equal(r.status,0,r.stderr.toString());
   assert.deepEqual(pinned(),meta);
 }
 toFile('after.json',pinned());
}
const median=a=>{const v=a.toSorted((x,y)=>x-y);assert.equal(v.length,32);return (v[15]+v[16])/2;};
export function evaluate(){
 const meta=pinned(),original=probe();
 for(const n of ['before','after'])assert.deepEqual(json(join(out,n+'.json')),meta);
 const cases=original.cases.map(({input,hash,variation})=>({input,hash,variation,stock:[],lmb:[],cut:[]}));
 let last=0;
 const rounds=schedule.map(([a,b])=>{
   const name=a+'-'+b,raw=read(join(out,name+'.ndjson')),record=json(join(out,name+'.json'));
   const {start,end}=record;
   assert(Date.parse(start)>=last&&Date.parse(end)>=Date.parse(start));
   last=Date.parse(end);
   assert.deepEqual(record,{a,b,start,end,args:[meta.luid,files[a],files[b]],raw:sha(raw),code:0,stderr:''});
   const rows=raw.toString().trim().split(/\r?\n/).map(JSON.parse);
   const result=inspectProbe(rows,meta.luid);
   for(const [k,c] of result.cases.entries()){
     assert.equal(c.hash,cases[k].hash);assert.equal(c.variation,cases[k].variation);
   }
   for(const r of rows.slice(1))if(r.n>=2)cases[r.case][r.candidate?b:a].push(r.ticks);
   return {a,b,raw:record.raw,cases:result.cases};
 });
 const mediansUs=cases.map(({input,hash,stock,lmb,cut})=>({input,hash,stock:median(stock)/100,lmb:median(lmb)/100,cut:median(cut)/100}));
 return {meta,rounds,mediansUs,dispatches:rounds.length*72,measuredPerInputPerVariant:32,
  scope:'Fixed synthetic inputs. Each pair includes both launch orders. Timing excludes first A and B. No scene or frame-rate inference.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['run','verify'].includes(op));
 if(op==='run')run();
 const r=evaluate();
 if(op==='run')toFile('result.json',r);
 assert.deepEqual(json(join(out,'result.json')),r);
 assert.equal(readdirSync(out).length,15);
 console.table(r.mediansUs);
}
