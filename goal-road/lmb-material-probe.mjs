// Isolate the actual material trees, compare both programs on the GPU and
// independently check each returned image against a CPU hash of all channels.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {read,base,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {materialKeys,materialFlags,probeParts} from './lmb-material.mjs';
import {args,lab,checkTools,dxc} from './lmb-material-compile.mjs';
import {inspectProbe,probe} from './lmb-mask-probe.mjs';
const host=join(base,'reports/vram/lmb-mask'),exe=join(host,'check-mask.exe');
const out=join(lab,'probe');
const values=[0,1,11];
export function cpuOutput(k){
 assert([0,1,2,3].includes(k));
 const ieee=new Float32Array(1),raw=new Uint32Array(ieee.buffer);
 let h=2166136261,variation=0;
 const hit=word=>{h=Math.imul(h^word,16777619)>>>0;};
 const counts=Array(32).fill(0);
 for(let y=0;y<260;y++)for(let x=0;x<272;x++){
   if(x>=256||y>=256){for(let j=0;j<4;j++)hit(0x3f400000);continue;}
   const tile=(x>>3)+32*(y>>3),lane=(x&7)+8*(y&7);
   const m=values[k===3?tile%3:k];
   const id=(m===0?tile:m===1?lane:lane*13+tile*7)&31;
   counts[id]++;
   if(materialFlags[id]!==0)variation++;
   for(const value of [materialFlags[id],id,tile*64+lane,m]){
     ieee[0]=value;hit(raw[0]);
   }
 }
 assert(counts.every(n=>n>0));
 return {hash:h.toString(16).padStart(8,'0'),variation,counts};
}
function source(key,mode){
 const {input,output,table,before,after}=probeParts(read(join(lab,'before',key+'.compute.hlsl')).toString(),key);
 return (mode==='after'?table:'')+
 '[WaveSize(32)]\n[numthreads(64,1,1)]\nvoid main(uint3 g: SV_GroupID, uint lane: SV_GroupIndex){\n'+
 'Texture2D<float4> kind=ResourceDescriptorHeap[5];\nRWTexture2D<float4> dest=ResourceDescriptorHeap[9];\n'+
 'uint t=g.x; uint2 tile=uint2(t&31u,t>>5); uint m=asuint(kind.Load(int3(tile,0)).x);\n'+
 'uint '+input+'=(m==0u?t:(m==1u?lane:lane*13u+t*7u)) & 31u;\n'+(mode==='after'?after:before)+'\n'+
 'dest[tile*8u+uint2(lane&7u,lane>>3)]=float4('+output+','+input+',t*64u+lane,m);\n}\n';
}
export function validateRows(rows,luid){
 const report=inspectProbe(rows,luid);
 const inputs=['uniform-group','lane-index','permuted','mixed-tiles'];
 for(const [k,c] of report.cases.entries()){
   const expected=cpuOutput(k);
   assert.equal(c.hash,expected.hash);assert.equal(c.variation,expected.variation);
   c.input=inputs[k];c.materialCounts=expected.counts;
 }
 return report;
}
export function exercise(create=false){
 checkTools();
 const {adapter,provenance}=probe(),core=sha(read(join(host,'D3D12/D3D12Core.dll')));
 assert.equal(core,'70a6d47d335b4a15180544c01a35b84474522a369dc582d85fe057313a3aeaa0');
 if(create&&!existsSync(out))mkdirSync(out);
 pathCheck(out);
 const rows=[];
 for(const key of materialKeys){
   const programs=['before','after'].map(mode=>{
     const file=join(out,key+'-'+mode+'.hlsl'),bin=file.replace('.hlsl','.dxil');
     const text=source(key,mode);
     if(create&&!existsSync(file))fresh(file,text);
     assert.equal(read(file).toString(),text);
     if(create&&!existsSync(bin))dxc(...args,file,'-Fo',bin);
     const ir=dxc('-dumpbin',bin);
     assert(ir.includes('; NumThreads=(64,1,1)')&&ir.includes('; WaveSize=32'));
     return {bin,source:sha(text),hash:sha(read(bin)),branches:(ir.match(/^  br /gm)??[]).length};
   });
   assert(programs[0].branches>programs[1].branches);
   const data=join(out,key+'.ndjson'),argv=[adapter.luid,...programs.map(p=>p.bin)];
   const proof=join(out,key+'.json');
   if(create&&!existsSync(data)){
     assert(!existsSync(proof));
     assert.equal(sha(read(exe)),provenance.exe);
     const r=spawnSync(exe,argv,{cwd:host,windowsHide:true,timeout:60000});
     fresh(data,r.stdout);
     assert.equal(r.status,0,r.stderr.toString());
     assert.equal(r.stderr.length,0);
     fresh(proof,JSON.stringify({argv,programs,core,exe:provenance.exe,trace:sha(r.stdout)},null,2)+'\n');
   }
   const raw=read(data);
   for(const p of programs)assert.equal(sha(read(p.bin)),p.hash);
   assert.deepEqual(JSON.parse(read(proof)),{argv,programs,core,exe:provenance.exe,trace:sha(raw)});
   const result=validateRows(raw.toString().trim().split(/\r?\n/).map(JSON.parse),adapter.luid);
   rows.push({key,proof:sha(read(proof)),...result});
 }
 const report={rows,scope:'Isolated material classification. Not a whole shader or game image equivalence proof.'};
 const path=join(out,'result.json');
 if(create&&!existsSync(path))fresh(path,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(path)),report);
 return report;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['run','verify'].includes(op));
 for(const row of exercise(op==='run').rows)console.log(row.key,row.cases.map(c=>[c.beforeUs,c.afterUs]));
}
