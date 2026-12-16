// Historical context only. Trials differed in other settings and are not repeats.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {blake3} from './remat-cache.mjs';
import {fingerprint} from '../goal-cone/variant.mjs';
import {location} from './pilot-review.mjs';
import {blocks,aggregate} from './lmb-gpu-review.mjs';
const root=join(base,'reports/vram'),lab=join(root,'lmb-mask');
const key='b1eb5db361c10621';
const json=f=>JSON.parse(read(f));
const entry=q=>q.entries.find(e=>e.stage==='compute'&&e.hash===key);
function row(n){
 const dir=join(root,n===36?'lmb-c56obs':'lmb-profile');
 const id='lmb-pad-'+n,{run,req}=location(id);
 const bytes=read(join(dir,'review-'+n+'.json')),g=json(join(dir,'gpu-'+n+'.json'));
 const w=JSON.parse(bytes).window;
 assert.equal(sha(bytes),g.reviewSHA256);
 assert.equal(g.id,id);
 assert.equal(g.exe,req.sha256);
 assert(req.fg===false&&req.rt==='hardware'&&req.cap===60&&req.requiredExtent==='2560x1440');
 assert.deepEqual(req.output,[3840,2160]);
 const log=read(join(run,'play.log.err'));
 assert.equal(sha(log),g.logSHA256);
 const text=log.toString(),code=read(join(root,'lmb-mask-cut',n===37?'after.dxil':'before.dxil'));
 const prefix=blake3(code).toString('hex').slice(0,16);
 const tag='size='+code.length+' blake3='+prefix+' vkd3d_hash='+fingerprint(code)+' digest="kept"';
 const hits=text.split(/\r?\n/).filter(l=>l.includes('shader replaced hash="'+key+'"'));
 assert(hits.length>0&&hits.every(l=>l.includes(tag)&&Date.parse(l.split(' ')[0])<Date.parse(w.startUtc)),'missing load '+n);
 const {rows}=blocks(text,g.window);
 const q=aggregate(rows,'graphics'),mask=entry(q);
 assert.deepEqual(mask,entry(g.queues.graphics));
 assert.equal(mask.reports,rows.length);
 assert.equal(mask.framesListed,g.card.frames);
 assert.equal(mask.reports,11);
 const series=rows.map(r=>entry(aggregate([r],'graphics')).listedMsPerFrame);
 return {n,exe:g.exe,log:g.logSHA256,prefix,frames:w.frames,fps:w.fps,low:w.low1Fps,
    graphics:q.perFrame.total,compute:q.perFrame.compute,us:+(mask.listedMsPerFrame*1000).toFixed(3),
    minUs:+(Math.min(...series)*1000).toFixed(3),maxUs:+(Math.max(...series)*1000).toFixed(3),reports:series.length};
}
export function history(){
 const rows=[21,22,23,25,26,28,29,31,33,35,36,37].map(row);
 const stock=rows.slice(0,-1),cut=rows.at(-1);
 const bounds=k=>[Math.min(...stock.map(r=>r[k])),Math.max(...stock.map(r=>r[k]))];
 const sorted=stock.map(r=>r.us).toSorted((a,b)=>a-b);
 return {rows,stock:{meanRangesUs:bounds('us'),medianOfMeansUs:sorted[5],allIntervalsUs:[bounds('minUs')[0],bounds('maxUs')[1]],
   fps:bounds('fps'),low:bounds('low')},candidateIntervalUs:[cut.minUs,cut.maxUs],
   scope:'Only shadow mask binary and target profile held across historical runs. Other shader, engine, camera and scene changes remain. No causal FPS attribution.'};
}
if(import.meta.main){
 const [op,...args]=process.argv.slice(2);
 assert(!args.length&&['write','verify'].includes(op));
 const data=history(),path=join(lab,'history.json');
 if(op==='write')fresh(path,JSON.stringify(data,null,2)+'\n');
 assert.deepEqual(json(path),data);
 console.log(data.stock,data.candidateIntervalUs);
}
