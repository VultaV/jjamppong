// Three read-only address changes vs the original cone on the Quality profile.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {variant} from '../goal-cone/variant.mjs';
import {validateShift} from './lmb-shift-arm.mjs';
import {shiftPack} from './lmb-shift-pack.mjs';
import {shaderSample} from './lmb-wave-review.mjs';
import {load,comparison} from './lmb-scatter-scene.mjs';

const dir=join(base,'reports/vram/lmb-profile');
const round=x=>+x.toFixed(6);
const json=f=>JSON.parse(read(f));

export async function compare(){
 const pack=shiftPack();
 const {pairs}=json(join(dir,'pack-35.json'));
 assert.equal(pairs.length,3);
 const sample=(n,folder,field)=>shaderSample(n,folder,pairs.map(p=>({
   key:p.file.slice(0,16),digest:p[field]
 })),validateShift,35);
 const a=await sample(29,variant,'before'),b=await sample(35,pack.folder,'after');
 for(const [i,p] of a.breakdown.entries()){
   const other=b.breakdown[i];
   assert.equal(other.key,p.key);
   assert.notEqual(other.shader.sha,p.shader.sha);
 }
 assert.deepEqual(a.seed,b.seed);assert.deepEqual(a.warm,b.warm);
 const deltas=Object.fromEntries(Object.keys(a.summary).map(k=>[k,round(b.summary[k]-a.summary[k])]));
 const scene=comparison(await load(29),await load(35));
 return {receipt:pack.receipt,control:a,trial:b,deltas,scene,
   scope:'One stationary minute each. GPU timing from complete intervals. No proof of visual parity, route performance or long-term stability.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length);
 const report=await compare(),out=join(dir,'shift-29-35.json');
 if(op==='write')fresh(out,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(json(out),report);
 console.table([report.control.summary,report.trial.summary,report.deltas]);
 console.log(report.scene.status,report.scene.failures);
}
