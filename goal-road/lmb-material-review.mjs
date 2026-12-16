// Two material classifiers vs the original cone on the Quality profile.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {variant} from '../goal-cone/variant.mjs';
import {validateMaterial} from './lmb-material-arm.mjs';
import {materialPack} from './lmb-material-pack.mjs';
import {shaderSample} from './lmb-wave-review.mjs';
import {load,comparison} from './lmb-scatter-scene.mjs';

const dir=join(base,'reports/vram/lmb-profile');
const round=x=>+x.toFixed(6);
const json=f=>JSON.parse(read(f));

export async function compare(){
 const pack=materialPack();
 const {pairs}=json(join(dir,'pack-38.json'));
 assert.equal(pairs.length,2);
 const sample=(n,folder,field)=>shaderSample(n,folder,pairs.map(p=>({
   key:p.file.slice(0,16),digest:p[field]
 })),validateMaterial,38);
 const a=await sample(29,variant,'before'),b=await sample(38,pack.folder,'after');
 for(const [i,p] of a.breakdown.entries()){
   const other=b.breakdown[i];
   assert.equal(other.key,p.key);
   assert.notEqual(other.shader.sha,p.shader.sha);
 }
 assert.deepEqual(a.seed,b.seed);assert.deepEqual(a.warm,b.warm);
 const deltas=Object.fromEntries(Object.keys(a.summary).map(k=>[k,round(b.summary[k]-a.summary[k])]));
 const scene=comparison(await load(29),await load(38));
 return {receipt:pack.receipt,control:a,trial:b,deltas,scene,
   scope:'One stationary minute each. GPU timing from complete intervals. No proof of visual parity, route performance or long-term stability.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length);
 const report=await compare(),out=join(dir,'material-29-38.json');
 if(op==='write')fresh(out,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(json(out),report);
 console.table([report.control.summary,report.trial.summary,report.deltas]);
 console.log(report.scene.status,report.scene.failures);
}
