import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {incident} from './pilot-incident.mjs';
import {evidence} from './pilot-gallery.mjs';
import {submission} from './pilot-latency.mjs';
import {location,checkpoint} from './pilot-review.mjs';
import {guardSubmission} from './pilot-submit.mjs';
import {validate} from './water-pilot.mjs';
const dir=join(base,'reports/vram/lmb-qs');
test('12 has device loss and cannot count as controls or performance',async()=>{
 const report=incident();
 assert.deepEqual(report,JSON.parse(read(join(dir,'fault-12.json'))));
 const {failedTrial:f,runs}=report;
 for(const [p,h] of Object.entries(f.hashes))assert.equal(sha(read(join(dir,'failure-12',p.split('/').at(-1)))),h);
 assert(runs.every(x=>x.pageFault.freed[0].kind==='CardTilesFixed'&&x.breadcrumbs.partial[0].name==='ExecuteIndirect'));
 assert(!f.benchmarkValid&&f.gapMs>0&&f.executedSplit===null);
 const id='lmb-pad-12';
 assert.throws(()=>validate(id,location(id).req),/retired/);
 await assert.rejects(checkpoint(id,true));
});
test('only hypothetical reported submission lead is accepted for 11',()=>{
 const saved=JSON.parse(read(join(dir,'latency-11.json')));
 const log=read(join(location('lmb-pad-11').run,'play.log.err')).subarray(0,saved.results.logPrefixBytes).toString();
 const range=saved.results.still;
 assert.deepEqual(submission(log,range),saved.submission);
 for(const [x,y] of [['mode="report"','mode="1"'],['order_violations=0','order_violations=1'],['unmatched=0','unmatched=1']])
  assert.throws(()=>submission(log.replace(x,y),range));
});
test('guard only stages on the verified base and preserves the staged host source',()=>{
 const src='crates/larp-gpu/src/host/sendprep.rs';
 const original=read(join(base,'bench-lmb-qs',src));
 const guarded=guardSubmission(original);
 assert.equal(guarded,read(join(base,'bench-lmb-guard',src)).toString());
 assert.throws(()=>guardSubmission(Buffer.concat([original,Buffer.from(' ')])));
 assert(!guarded.includes('_ => LIVE'));
 assert.match(guarded,/Step::Host\(_\) => s.intact = true/);
 assert.match(guarded,/rt_read\.load\(Relaxed\) \|\| h.rt_write\.load\(Relaxed\)/);
});
test('verified gallery opens on resumed direction and exposes 18 matching images',async()=>{
 const data=await evidence('11');
 assert.equal(data.resumed,3);
 const html=read(join(dir,'controls-11.html')).toString();
 assert.equal(html,read(join(import.meta.dirname,'pilot-gallery.template.html')).toString().replace('/*DATA*/',()=>JSON.stringify(data)));
 const nodes={},children=[];
 const document={getElementById:id=>nodes[id]??={append(el){children.push(el)},value:'1'},createElement:()=>({setAttribute(k,v){this[k]=v}})};
 vm.runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{document},{timeout:1000});
 assert.equal(children.length,6);
 assert.equal(children[3]['aria-pressed'],'true');
 for(const [i,s] of data.steps.entries()){
   children[i].onclick();
   for(const j of [0,1]){
     nodes.which.value=String(j);nodes.which.onchange();
     assert.equal(nodes.before.src,s.sources[j]);assert.equal(nodes.after.src,s.sources[2]);
     assert.equal(nodes.first.href,nodes.before.src);assert.equal(nodes.last.href,nodes.after.src);
   }
 }
});
