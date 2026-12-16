// Local lab only. No shader from this directory is registered by the player.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync,mkdirSync,readdirSync} from 'node:fs';
import {base,fresh,pathCheck,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {studyPairs,compileShadowTrial} from './lmb-pass-pairs.mjs';

const lab=join(base,'reports/vram/lmb-compare/passes-29-32');
const trial=join(lab,'wave8'), stem='96ccb14ef981fd85.compute';
const fields=['_22285','_22286','_22295','_22320','_22297','_22298'];
const kinds=['min','max','sum','sum','min','max'];
const head='        uint _22263 = ',tail='        float _22322 = ';
function cut(text,start,end){
 const a=text.indexOf(start),b=text.indexOf(end,a+start.length);
 assert(a>=0&&a===text.lastIndexOf(start)&&b>a&&b===text.lastIndexOf(end));
 return text.slice(a,b);
}
export function makeTrial(local,upstream){
 assert.equal(sha(local),'93701b1474ccc83bcf36edb51e6eaa15041262b7e8265a1085a61d7f227e29a7');
 assert.equal(sha(upstream),'3fec21feaad21628c71d29739a210cd89ba1099af44f5bff91df34617c9580d8');
 const src=local.toString().replaceAll('\r\n','\n'),other=upstream.toString().replaceAll('\r\n','\n');
 const helpers=cut(other,'uint wave_min8(uint v)','uint shifted_by(');
 const original=cut(src,head,tail);
 const common=cut(original,'        float _22299','        float _22320');
 const fast=cut(other,'        uint _22285 = wave_min8','        float _22299 = ');
 let slow=original.replace(common,''),shuffles=fast,decl='';
 const srcOps=[...slow.matchAll(/Interlocked(Min|Max|Add)\(_92\[[^\]]+\], (.*), _\d+\);/g)];
 assert.equal(srcOps.length,6);
 fields.forEach((id,index)=>{
   const type=index===3?'float':'uint',prefix=type+' '+id+' = ';
   const [_,name,value]=srcOps[index];
   assert.equal(name==='Add'?'sum':name.toLowerCase(),kinds[index]);
   const call='wave_'+kinds[index]+'8('+value+')';
   assert(shuffles.includes(prefix+(type==='float'?'float('+call+')':call)+';'));
   assert.equal(slow.split(prefix).length,2);
   shuffles=shuffles.replace(prefix,id+' = ');
   slow=slow.replace(prefix,id+' = ');
   decl+='        '+type+' '+id+';\n';
 });
 const indent=s=>s.trimEnd().split('\n').map(line=>'    '+line).join('\n');
 const block=decl+'        [branch] if (WaveActiveCountBits(true) == 32u)\n        {\n'+indent(shuffles)+
   '\n        }\n        else\n        {\n'+indent(slow)+'\n        }\n'+common;
 const credit='// Modified in Jjamppong on 2026-12-16. Eight-lane helpers and six reductions adapted from LARP More Better, 42e1644, '+stem+'.hlsl (see LICENSE).\n';
 return credit+src.replace('void comp_main()',helpers+'void comp_main()').replace(original,block);
}

// Model the intended unsigned reductions, not memory execution order on the GPU.
export function slot(lane){
 assert(Number.isInteger(lane)&&lane>=0&&lane<32);
 const x=lane%8,y=(lane>>>3)%4,pair=x>>>1;
 const t=(((y<<2)&4)|(x&1))+(2147483646&pair);
 return (t>>>2)+(4294967294&y);
}
export function checkWave(){
 const lanes=Array.from({length:32},(_,i)=>i);
 for(const lane of lanes)assert.equal(slot(lane),lane>>>3);
 // Prove the XOR network visits each source exactly once with no cross-group traffic.
 let masks=lanes.map(i=>1<<i);
 for(const bit of [1,2,4])masks=masks.map((a,i)=>{
   const b=masks[i^bit];assert.equal(a&b,0);return a|b;
 });
 masks.forEach((a,i)=>assert.equal(a,255<<(8*slot(i))));
 let seed=0x96ccb14e;
 function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed;}
 const ops={min:Math.min,max:Math.max,sum:(a,b)=>(a+b)>>>0};
 const vectors=1024;
 for(let n=0;n<vectors;n++){
   const x=lanes.map(i=>n===0?0:n===1?0xffffffff:n===2?i:n===3?(1<<i)>>>0:rand());
   for(const [name,op] of Object.entries(ops)){
     const expected=Array(4).fill(name==='min'?0xffffffff:0);
     x.forEach((v,i)=>{const k=slot(i);expected[k]=op(expected[k],v);});
     let actual=x;
     for(const bit of [1,2,4])actual=actual.map((v,i)=>op(v,actual[i^bit]));
     actual.forEach((v,i)=>assert.equal(v,expected[slot(i)]));
   }
 }
 return {lanes:32,slots:4,vectors,checks:vectors*3*32};
}
export function runTrial(build=false){
 const {results,tools}=studyPairs(false);
 const ref=results.find(p=>p.name===stem+'.hlsl');
 assert(ref.localMatchesCone&&ref.sameAbi);
 const src=makeTrial(...['local','upstream'].map(dir=>read(join(lab,dir,ref.name))));
 if(build&&!existsSync(trial))mkdirSync(trial);
 pathCheck(trial);
 const files=['shadow.hlsl','trace_shadow_rays.hlsli','LICENSE','shadow.dxil','review.json'];
 assert(readdirSync(trial).every(f=>files.includes(f)));
 function keep(name,data){
   const dst=join(trial,name);
   if(build&&!existsSync(dst))fresh(dst,data);
   assert.deepEqual(read(dst),Buffer.from(data));
 }
 keep('LICENSE',read(join(lab,'LICENSE')));
 keep('trace_shadow_rays.hlsli',read(join(lab,'local/trace_shadow_rays.hlsli')));
 keep('shadow.hlsl',src);
 const model=checkWave(),candidate=compileShadowTrial(trial,tools,build);
 assert.deepEqual(candidate.abi,ref.local.abi);
 assert.equal(candidate.calls['atomicBinOp.i32'],ref.local.calls['atomicBinOp.i32']);
 assert.equal(candidate.calls['waveReadLaneAt.i32']-ref.local.calls['waveReadLaneAt.i32'],18);
 const report={model,key:ref.key,source:sha(src),local:ref.local.sha,upstream:ref.upstream.sha,
   unchangedInterface:true,extraLaneReads:18,candidate,
   limit:'Offline only. Full wave32 reductions modelled, fallback retained. No GPU timing, mask distribution, divergence, LDS ordering or image validation.'};
 keep('review.json',JSON.stringify(report,null,2)+'\n');
 return report;
}
if(import.meta.main){
 const [mode,...extra]=process.argv.slice(2);
 assert(!extra.length&&['build','verify'].includes(mode));
 const {model,candidate,extraLaneReads}=runTrial(mode==='build');
 console.log({model,sha:candidate.sha,ir:candidate.lines,extraLaneReads});
}
