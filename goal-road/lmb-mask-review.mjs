// One early path in b1eb vs the original cone on the Quality profile.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {variant} from '../goal-cone/variant.mjs';
import {validateMask} from './lmb-mask-arm.mjs';
import {maskPack} from './lmb-mask-pack.mjs';
import {shaderSample} from './lmb-wave-review.mjs';
import {load,comparison} from './lmb-scatter-scene.mjs';

const dir=join(base,'reports/vram/lmb-profile');
const round=x=>+x.toFixed(6);
const json=f=>JSON.parse(read(f));

export async function compare(){
 const pack=maskPack();
 const {pairs}=json(join(dir,'pack-37.json'));
 assert.equal(pairs.length,1);
 const sample=(n,folder,field)=>shaderSample(n,folder,pairs.map(p=>({
   key:p.file.slice(0,16),digest:p[field]
 })),validateMask,37);
 const a=await sample(29,variant,'before'),b=await sample(37,pack.folder,'after');
 assert.notEqual(a.shader.sha,b.shader.sha);
 assert.deepEqual(a.seed,b.seed);assert.deepEqual(a.warm,b.warm);
 const deltas=Object.fromEntries(Object.keys(a.summary).map(k=>[k,round(b.summary[k]-a.summary[k])]));
 const scene=comparison(await load(29),await load(37));
 return {receipt:pack.receipt,control:a,trial:b,deltas,scene,
   scope:'One stationary minute each. GPU timing from complete intervals. No proof of visual parity, route performance or long-term stability.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length);
 const report=await compare(),out=join(dir,'mask-29-37.json');
 if(op==='write')fresh(out,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(json(out),report);
 console.table([report.control.summary,report.trial.summary,report.deltas]);
 console.log(report.scene.status,report.scene.failures);
}
