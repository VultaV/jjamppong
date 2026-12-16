// Validate a frozen C56 hardware probe without issuing any GPU commands.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
const folder=join(base,'reports/vram/lmb-c56');
const round=x=>Math.round(x*1e6)/1e6;
const median=a=>{assert.equal(a.length,8);const v=[...a].sort((x,y)=>x-y);return round((v[3]+v[4])/2);};
const rows=b=>b.toString().trim().split(/\r?\n/).map(s=>JSON.parse(s));
export function audit(records,luid){
 const [adapter,...runs]=records;
 assert.match(luid,/^[0-9a-f]{16}$/);
 assert.deepEqual(adapter,{amd:'1002:7550',luid});
 assert.equal(runs.length,36);
 const result={adapter,verifiedBytes:0,actualCopies:0};
 for(const [ix,q] of ['direct','compute'].entries()){
   const times=[];
   const order='AB'+'ABBA'.repeat(4);
   for(let i=0;i<18;i++){
     const r=runs[ix*18+i],batched=order[i]==='B';
     assert(Number.isSafeInteger(r.ticks)&&r.ticks>0);
     assert.deepEqual(r,{queue:q,round:i,batched,chains:128,copies:768,barriers:batched?896:1536,
        bytesVerified:6291456,ticks:r.ticks,frequency:100000000});
     result.verifiedBytes+=r.bytesVerified;
     result.actualCopies+=r.copies;
     times.push(round(r.ticks*1e6/r.frequency));
   }
   const pairs=[];
   for(let i=2;i<18;i+=2){
     const [a,b]=order[i]==='A'?[times[i],times[i+1]]:[times[i+1],times[i]];
     pairs.push({first:order[i],controlUs:a,trialUs:b,savedUs:round(a-b)});
   }
   const a=median(pairs.map(p=>p.controlUs)),b=median(pairs.map(p=>p.trialUs));
   result[q]={warmupUs:times.slice(0,2),pairs,controlMedianUs:a,trialMedianUs:b,
     pairedSavedMedianUs:median(pairs.map(p=>p.savedUs)),pctChangeOfMedians:round((b/a-1)*100),
     fasterPairs:pairs.filter(p=>p.savedUs>0).length};
 }
 return result;
}
export function review(){
 const bindings={
   'goal-road/lmb-c56-probe.cpp':'cdbd66b7aa6f51c459605ef00cf5e495b1c64f15cf8dbf560cff847c3fb5aa3c',
   'reports/vram/lmb-c56/hardware.ndjson':'cedbbb5053c65717b16ab02194991e9407ecd015a80001a67dca48eb14f081b6',
   'reports/vram/lmb-compare/42e1644/crates/larp-gpu/src/barriers.rs':'ff9034b561de7d7e9da731987d722ae3a4426806e18893a0dfe608bca35c207e',
   'bench-lmb-profile/crates/larp-gpu/src/barriers.rs':'d721505548e5d52d50c5064839da657e844740208e038bf106f92d10ff856d0c',
   'reports/vram/lmb-profile/memory-35.ndjson':JSON.parse(read(join(folder,'../lmb-profile/metrics-35.json'))).memorySHA256
 };
 for(const [name,digest] of Object.entries(bindings))assert.equal(sha(read(join(base,name))),digest,name);
 const samples=rows(read(join(folder,'../lmb-profile/memory-35.ndjson')));
 const ids=samples.map(r=>{
   const m=/^pid_22348_luid_0x([0-9a-f]{8})_0x([0-9a-f]{8})_phys_0$/i.exec(r.gpuInstance);
   assert(m);return (m[1]+m[2]).toLowerCase();
 });
 assert.equal(new Set(ids).size,1);
 return {bindings,probeSHA256:'febd708b89151aff33b99a5fd9538ccf081d9a70ef95c940ab5bef08b25d2462',
   coreSHA256:'70a6d47d335b4a15180544c01a35b84474522a369dc582d85fe057313a3aeaa0',
   ...audit(rows(read(join(folder,'hardware.ndjson'))),ids[0]),
   scope:'Synthetic only. Same-adapter isolated chains of six copies. Whole buffers verified, including guards. First AB excluded from time statistics. No game FPS inference.'};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op));
 const r=review(),out=join(folder,'result.json');
 if(op==='write')fresh(out,JSON.stringify(r,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(out)),r);
 for(const kind of ['direct','compute']){
   const {pairs,warmupUs,...summary}=r[kind];console.log(kind,summary);
 }
}
