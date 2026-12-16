// Guarded 96cc vs the same cone on the same FSR Quality profile.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {blake3} from './remat-cache.mjs';
import {variant,fingerprint} from '../goal-cone/variant.mjs';
import {location} from './pilot-review.mjs';
import {metrics} from './lmb-anchor-metrics.mjs';
import {blocks,aggregate,evidence} from './lmb-gpu-review.mjs';
import {validate33} from './lmb-33-arm.mjs';
import {wavePackage} from './lmb-wave-pack.mjs';
import {load,comparison} from './lmb-scatter-scene.mjs';

const dir=join(base,'reports/vram/lmb-profile');
const round=x=>+x.toFixed(6),key='96ccb14ef981fd85';
const json=f=>JSON.parse(read(f));

export async function shaderSample(n,folder,pairs,validate,target){
 assert(pairs.length&&new Set(pairs.map(p=>p.key)).size===pairs.length);
 const id='lmb-pad-'+n,loc=location(id),req=loc.req;
 assert.equal(validate(req),n===target);
 assert.equal(req.balance,id);
 assert(req.fg===false&&req.rt==='hardware'&&req.cap===60&&req.requiredExtent==='2560x1440');
 const {mode,...warm}=json(join(loc.folder,'warm-pad-'+n+'.json'));
 assert.equal(mode,id);
 const seed=json(join(loc.folder,'seed-pad-'+n+'.json'));
 assert.deepEqual(seed,{slots:req.slots,digest:req.inputSha256,fullDigest:req.fullDigest});
 const m=await metrics(String(n)),g=await evidence(String(n));
 assert.deepEqual(m,json(join(dir,'metrics-'+n+'.json')));
 assert.deepEqual(g,json(join(dir,'gpu-'+n+'.json')));
 const w=json(join(dir,'review-'+n+'.json')).window;
 const log=read(join(loc.run,'play.log.err')).toString();
 assert.equal(sha(log),g.logSHA256);
 const {rows}=blocks(log,g.window),q=g.queues.graphics;
 const breakdown=pairs.map(({key,digest})=>{
   const path=join(folder,key+'.compute.dxil'),bytes=read(path);
   assert.equal(sha(bytes),digest);
   const prefix=blake3(bytes).toString('hex').slice(0,16),hash=fingerprint(bytes);
   const tag='shader replaced hash="'+key+'"';
   const hits=log.split(/\r?\n/).filter(l=>l.includes(tag));
   assert(hits.length&&log.includes('folder='+folder+' usable=95 with_structure_views=64 with_interface=6 refused=0'));
   assert(!/shader replacement refused|shader replacement not used:|retrying without shader replacements|retrying with the translation|screen effects left out: the program does not translate/.test(log));
   for(const l of hits){
     assert(l.includes(tag+' stage="compute" file='+path+' size='+bytes.length+' blake3='+prefix+' vkd3d_hash='+hash+' digest="kept" '));
     assert(Date.parse(l.split(' ')[0])<Date.parse(w.startUtc));
   }
   const shadow=r=>r.entries.find(e=>e.stage==='compute'&&e.hash===key);
   const series=rows.map(row=>{
     const p=shadow(aggregate([row],'graphics'));assert.equal(p.reports,1);
     return {frames:row.frames,ms:p.listedMsPerFrame};
   });
   assert.equal(shadow(q).reports,g.card.reports);
   assert.equal(shadow(q).framesListed,g.card.frames);
   assert.equal(g.card.missingMarks.reportsAbovePrintedZero,0);
   return {key,shader:{sha:digest,prefix,hash,path,hits},series,ms:shadow(q).listedMsPerFrame};
 });
 const sum=f=>round(breakdown.reduce((s,v)=>s+f(v),0));
 const series=rows.map(({frames},i)=>({frames,ms:sum(v=>v.series[i].ms)}));
 const sorted=series.map(r=>r.ms).sort((a,b)=>a-b);
 return {id,seed,warm,log:g.logSHA256,...(pairs.length===1?{shader:breakdown[0].shader}:{breakdown}),series,
   frames:w.frames,summary:{fps:w.fps,low:w.low1Fps,p99:w.p99ms,graphics:q.perFrame.total,
     shadow:sum(v=>v.ms),min:sorted[0],max:sorted.at(-1)}};
}
export async function compare(){
 const pack=wavePackage();
 const sample=(n,folder,digest)=>shaderSample(n,folder,[{key,digest}],validate33,33);
 const [pair]=json(join(dir,'pack-33.json')).pairs;
 const a=await sample(29,variant,pair.before),b=await sample(33,pack.folder,pair.after);
 assert.deepEqual(a.seed,b.seed);assert.deepEqual(a.warm,b.warm);
 const deltas=Object.fromEntries(Object.keys(a.summary).map(k=>[k,round(b.summary[k]-a.summary[k])]));
 const scene=comparison(await load(29),await load(33));
 return {receipt:pack.receipt,control:a,trial:b,deltas,scene,
   scope:'One stationary minute each. GPU timing from complete intervals. No active-mask counts, proof of visual parity, route performance or long-term stability.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(op)&&!rest.length);
 const report=await compare(),out=join(dir,'wave-29-33.json');
 if(op==='write')fresh(out,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(json(out),report);
 console.table([report.control.summary,report.trial.summary,report.deltas]);
 console.log(report.scene.status,report.scene.failures);
}
