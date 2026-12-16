// Correlate cache entries with actual pipeline selection and complete GPU reports.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {evidence} from './lmb-gpu-review.mjs';
import {controls} from './lmb-zero-compare.mjs';
import {exactEngine,exactSource} from './pilot-quality.mjs';
import {location} from './pilot-review.mjs';
import {compareFrames} from './camera-shift.mjs';
import {selected} from './lmb-zero.mjs';
import {sha} from './shadow-local.mjs';
const dir=join(base,'reports/vram/lmb-exact');
const json=p=>JSON.parse(read(p));
const safe=s=>/^[0-9a-f]{64}$/.test(s);
export function cacheCheck(pre,post,plain,guarded,groups,log){
 const ids=[...selected,'39f0e9aeb156a61c'];
 for(const a of [pre,post,plain,guarded])assert.deepEqual(a.map(x=>x.id),ids);
 assert.equal(new Set(pre.map(x=>x.build)).size,1);
 assert.equal(new Set(pre.map(x=>x.key)).size,ids.length);
 const lines=log.split(/\r?\n/);
 const start=lines.find(s=>s.includes('camera minute v1 event="begin"'));
 assert(start);
 const loaded=lines.filter(s=>s.includes('shader replacements: folder read folder='));
 assert(loaded.length===1&&loaded[0].endsWith('folder='+join(base,'variants/cone')+' usable=95 with_structure_views=64 with_interface=6 refused=0'));
 assert(!/shader replacement refused|retrying without shader replacements|retrying with the translation|screen effects left out: the program does not translate|shader replacement not used: .*c89f7bd38af4f529/.test(log));
 const data=ids.map((id,i)=>{
   const a=pre[i],b=post[i],c=plain[i],d=guarded[i];
   assert(!a.hit&&safe(a.key)&&safe(a.build)&&a.container.startsWith(id)&&typeof b.hit==='boolean');
   assert.deepEqual({...a,hit:b.hit},b);
   for(const k of ['container','rules','dxil','bytes','stripped'])assert.equal(b[k],d[k]);
   assert.equal(d.container,c.container);
   const changed=d.dxil!==c.dxil;
   assert.equal(changed,i<selected.length);
   const replacements=lines.filter(s=>s.includes('shader replaced hash="'+id+'"'));
   const active=replacements.length>0;
   if(active)assert(replacements.every(s=>s.includes('stage="compute"')&&s.includes(join(base,'variants/cone',id+'.compute.dxil'))&&Date.parse(s.split(' ')[0])<Date.parse(start.split(' ')[0])));
   const program=groups.queues.graphics.entries.find(g=>g.stage==='compute'&&g.hash===id);
   const observed=program?.reports??0;
   const route=active?'replacement':!b.hit?'unconfirmed':!changed?'control':'guarded cache';
   return {id,changed,hit:b.hit,route,stripped:b.stripped,observed,listedMs:program?.listedMsPerFrame??null};
 });
 const candidate=data.find(e=>e.id==='c89f7bd38af4f529');
 assert(candidate.route==='guarded cache'&&candidate.stripped&&candidate.observed===groups.card.reports&&candidate.listedMs>0,'no verified treatment for temporal resolve');
 return data;
}
export async function report24(){
 const {trials}=await controls();
 const {folder,frames,req,run}=location('lmb-pad-24');
 const g=await evidence('24');
 assert.deepEqual(g,json(join(dir,'gpu-24.json')));
 const {balance,sha256,verified,memory,...params}=req;
 assert.equal(balance,'lmb-pad-24');
 assert.equal(exactEngine,sha256);
 assert.equal(verified.source,exactSource);
 assert.equal(verified.engine,exactEngine);
 const {sha256:control,verified:baseline,memory:starter,...conditions}=trials[0].settings;
 assert(control!==sha256&&baseline.titleHash===verified.titleHash);
 assert.deepEqual(params,conditions);
 assert.deepEqual(memory,{...starter,JJAM_LMB_ZERO_PRODUCT:'1'});
 const {mode,...cache}=json(join(folder,'warm-pad-24.json'));
 assert(mode===balance);
 assert.deepEqual(cache,trials[0].cache);
 const raw=read(join(run,'play.log.err'));
 assert.equal(sha(raw),g.logSHA256);
 const log=raw.toString();
 const checked=cacheCheck(json(join(dir,'cache-before.json')),json(join(dir,'cache-after.json')),
   json(join(dir,'../lmb-zero/proof-0.json')),json(join(dir,'../lmb-zero/proof-1.json')),g,log);
 const {frame}=json(join(folder,'minute-pad-24.json'));
 const picture=join(frames,'frame-'+frame+'.png');
 const alignment={};
 for(const axis of ['x','y']){
    const {action}=await compareFrames([trials[0].picture,trials[0].picture,picture],axis);
    const {direction,medianX4kPx,medianY4kPx,agree,matches}=action;
    alignment[axis]={direction,medianPx:axis==='x'?medianX4kPx:medianY4kPx,agree,matches};
 }
 const line=log.split(/\r?\n/).find(s=>s.includes("pipelines: the title's render phases are built"));
 assert(line);
 const time=s=>Date.parse(s.split(' ')[0]);
 const phasesReadySec=(time(line)-time(log))/1000;
 const {window}=json(join(dir,'review-24.json'));
 return {scope:'One guarded trial. Full shader cache key changed. No isolated FPS or image quality causal estimate.',
    image:picture,imageSHA256:sha(read(picture)),alignment,phasesReadySec,checked,window,
    controls:trials.map(t=>({id:t.id,fps:t.window.fps,low1:t.window.low1Fps,listedMs:t.program.listedMsPerFrame})),
    reports:g.card.reports,covered:g.card.frames,perFrame:g.queues.graphics.perFrame};
}
if(import.meta.main){
 const op=process.argv[2];
 assert(process.argv.length===3&&['write','verify'].includes(op));
 const data=await report24(),p=join(dir,'validation.json');
 if(op==='write')fresh(p,JSON.stringify(data,null,2)+'\n');
 assert.deepEqual(json(p),data);
 console.log(data.alignment,data.phasesReadySec,data.reports,data.covered);
 console.table(data.checked);
}
