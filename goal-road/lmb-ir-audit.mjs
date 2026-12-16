// Per-variant replay of the pinned trial-21 source containers. Fail closed on
// unsupported graph syntax. No output is consumed by a live game at this step.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {fresh,read} from './vram-package.mjs';
import {pipe,dir,modes} from './lmb-ir-pipe.mjs';
import {graph,compare} from './lmb-ir-order.mjs';
import {driverPair,auditLayouts} from './lmb-dx-layout.mjs';
import {sha} from './shadow-local.mjs';
const probe='39f0e9aeb156a61c',strategy='balanced_sink_remat';
const excluded='6697dff15287e544';
function inspect(item){
 try{return graph(item.ir)}
 catch(error){
   if(error.code!=='ERR_ASSERTION')throw error;
   return {unsupported:String(error.message).split('\n')[0].slice(0,96)};
 }
}
export function gate(report){
 const {driver,layouts,variants}=report;
 const chosen=variants?.[strategy]?.find(v=>v.id===probe);
 return !!(chosen?.diff?.match===true&&chosen.diff.checked>10000&&chosen.changed&&
    layouts?.rows?.find(r=>r.id===probe)?.matches?.length===1&&driver?.id===probe&&driver.mode===strategy&&
    driver.passes===2&&driver.candidate.sha256===chosen.sha256&&driver.baseline.sha256===chosen.origSha&&
    driver.witness.kind==='light'&&driver.witness.pso===driver.baseline.key&&driver.candidate.key!==driver.baseline.key&&
    driver.delta.vgpr<=0&&driver.delta.ldsBytes<=0&&driver.delta.scratchBytes<0);
}
function run(){
 const {batch,rows,helper}=pipe();
 const layouts=auditLayouts();
 const controls=batch('auto'),ref=new Map();
 const variants={},summary=[];let driver=null;
 for(const [id,entry] of controls)ref.set(id,inspect(entry));
 console.log('input',ref.size,'unsupported',Array.from(ref.values()).filter(r=>r.unsupported).map(r=>r.unsupported).slice(0,4));
 const baseline=Object.fromEntries(Array.from(ref,([id,f])=>[id,f.summary??{unsupported:f.unsupported}]));
 for(const mode of modes.slice(1)){
   const group=batch(mode);
   const results=rows.map(({hash:id,ms})=>{
     const a=controls.get(id),b=group.get(id);
     const before=ref.get(id),origSha=sha(a.code);
     const identity={id,baseMs:ms[0],origSha,sha256:sha(b.code),changed:!a.code.equals(b.code),retired:id===excluded};
     if(!identity.changed){assert.equal(a.ir,b.ir);return identity}
     const g=inspect(b);
     if(g.unsupported||before.unsupported)return {...identity,unsupported:g.unsupported??before.unsupported};
     const diff=compare(before,g);
     if(id===probe){
       console.log(mode,'probe',JSON.stringify(diff));
       if(mode===strategy&&diff.match)driver=driverPair(id,mode,a.code,b.code);
     }
     return {...identity,diff,summary:g.summary};
   });
   const changed=results.filter(x=>x.changed);
   const trace=changed.filter(x=>x.diff?.match&&!x.retired);
   const tally={mode,changed:changed.length,unsupported:changed.filter(x=>x.unsupported).length,orderSame:changed.filter(x=>x.diff?.sameOrder).length,
     matched:trace.length,baseMs:+trace.reduce((a,x)=>a+x.baseMs,0).toFixed(6)};
   console.log(JSON.stringify(tally));summary.push(tally);variants[mode]=results;
 }
 const report={scope:'Static IR comparison for trial 21 cached entries. Pure arithmetic can be shared and rescheduled. Counts and frame costs describe the original. No pixel, speed or stability guarantee. Eligibility limited to trial 27 only.',
    helper,layouts,baseline,variants,summary,driver};
 return {...report,approve27:gate(report)};
}
if(import.meta.main){
 const [cmd,...args]=process.argv.slice(2);
 assert(['write','verify','inspect'].includes(cmd)&&!args.length);
 const f=join(dir,'ir.json');
 if(cmd==='write')assert(!existsSync(f));
 const report=run();
 if(cmd==='write')fresh(f,JSON.stringify(report,null,2)+'\n');
 if(cmd!=='inspect')assert.deepEqual(JSON.parse(read(f)),report);
 console.log('approve27',report.approve27,report.driver?.delta);
}
