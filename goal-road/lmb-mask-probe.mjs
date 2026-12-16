import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';

const lab=join(base,'reports/vram/lmb-mask');
const median=xs=>{
 const a=xs.toSorted((x,y)=>x-y);
 assert.equal(a.length,8);
 return (a[3]+a[4])/2;
};
export function inspectProbe(rows,luid){
 const [adapter,...dispatch]=rows;
 assert.deepEqual(adapter,{amd:'1002:7550',luid});
 assert.equal(dispatch.length,72);
 const cases=['early','standard','neighbors','mixed-tiles'].map((input,k)=>{
   const sub=dispatch.slice(k*18,k*18+18);
   const {hash,variation}=sub[0];
   assert.match(hash,/^[0-9a-f]{8}$/);
   assert(Number.isSafeInteger(variation)&&variation>0&&variation<=65536);
   const order='01'+'0110'.repeat(4);
   for(const [n,r] of sub.entries()){
     assert(Number.isSafeInteger(r.ticks)&&r.ticks>0);
     assert.deepEqual(r,{case:k,n,candidate:+order[n],ticks:r.ticks,hz:100000000,
       missing:0,overrun:0,changed:0,variation,hash});
   }
   const samples=sub.slice(2);
   const times=[0,1].map(id=>samples.filter(r=>r.candidate===id).map(r=>r.ticks));
   const [beforeUs,afterUs]=times.map(t=>median(t)/100);
   let fasterPairs=0;
   for(let i=0;i<samples.length;i+=2){
     const [a,b]=samples.slice(i,i+2).sort((u,v)=>u.candidate-v.candidate);
     fasterPairs+=Number(b.ticks<a.ticks);
   }
   return {input,hash,variation,beforeUs,afterUs,fasterPairs,pairs:8};
 });
 assert.equal(new Set(cases.map(c=>c.hash)).size,4);
 return {adapter,dispatches:dispatch.length,synthetic:true,tiles:1024,checksPerDispatch:256*256,cases};
}
export function probe(write=false){
 const raw=read(join(lab,'hardware.ndjson'));
 const provenance={hardware:sha(raw),source:sha(read(join(base,'goal-road/lmb-mask-probe.cpp'))),exe:sha(read(join(lab,'check-mask.exe')))};
 assert.deepEqual(provenance,{hardware:'ae7ca362494412a544ce699d61acbb1ff8249e9314368dd163aec3515da39894',
   source:'c4e37ce07364bb8e0f93c13effbf2238d0c516e238b97a29e8280806d92654d4',
   exe:'411721df8399773f50a15dc79cab8b201522b1b03a483e52747fe34dc574eeb5'});
 const memory=read(join(base,'reports/vram/lmb-c56obs/memory-36.ndjson')).toString().replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 const instance=JSON.parse(memory[0]).gpuInstance;
 const m=/^pid_32660_luid_0x([a-f\d]{8})_0x([a-f\d]{8})_phys_0$/i.exec(instance);
 assert(m);
 const result={schema:1,provenance,...inspectProbe(raw.toString().trim().split(/\r?\n/).map(JSON.parse),(m[1]+m[2]).toLowerCase())};
 const out=join(lab,'result.json'), data=JSON.stringify(result,null,2)+'\n';
 if(write)fresh(out,data);
 assert.equal(read(out).toString(),data);
 return result;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length);
 console.table(probe(op==='write').cases);
}
