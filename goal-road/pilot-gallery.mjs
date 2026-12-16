// Offline viewer. Uses the original files in place and never requests input.
import {join,relative,sep} from 'node:path';
import assert from 'node:assert/strict';
import {base,read,fresh} from './vram-package.mjs';
import {location,replay} from './pilot-review.mjs';
import {prefix} from './pilot-state.mjs';
import {hash} from './launch.mjs';
const dir=join(base,'reports/vram/lmb-qs');
const rel=f=>relative(dir,f).split(sep).join('/');
const labels=['PLAYER 진행','시작 연출 해제','오른쪽 회전','왼쪽 회전','위로 회전','아래로 회전'];
const expected=['player','wake','pan-right','pan-left','tilt-up','tilt-down'];
export async function evidence(n){
 assert(/^[1-9]\d?$/.test(n));
 const id='lmb-pad-'+n;
 const {run,frames,file}=location(id);
 const {proof,logPrefixBytes}=await replay(id);
 assert.deepEqual(proof.map(x=>x.op),expected);
 const log=read(join(run,'play.log.err')).subarray(0,logPrefixBytes).toString();
 const journal=read(file);
 const end=JSON.parse(read(join(run,'exit.json')));
 assert(end.code===0&&end.signal===null);
 const events=log.split(/\r?\n/).filter(s=>s.includes('Jjamppong QA ')&&/QA (?:started|released|refused) /.test(s));
 assert.equal(events.length,12);
 let resumed=0;
 if(n==='11'){
   const checkpoint=read(join(dir,'checkpoint-11.jsonl'));
   assert(journal.subarray(0,checkpoint.length).equals(checkpoint));
   const state=prefix(checkpoint.toString().trimEnd().split('\n').map(s=>JSON.parse(s)),true);
   resumed=state.steps.length;
   assert.deepEqual(state.steps,expected.slice(0,3));
 }
 const steps=proof.map(({seq,op,frames:ids,digests,action},i)=>{
   const [a,b]=events.slice(i*2,i*2+2);
   const begin=+a.match(/ frame=(\d+) /)[1],end=+b.match(/ frame=(\d+) /)[1];
   assert(a.includes('started seq='+seq+' ')&&b.includes('released seq='+seq+' '));
   assert(ids[1]<=begin&&begin<end&&end<ids[2]);
   const sources=ids.map((num,j)=>{
     const path=join(frames,'frame-'+num+'.png'),buf=read(path);
     assert.equal(hash(buf),digests[j]);assert.equal(buf.readUInt32BE(16),3840);assert.equal(buf.readUInt32BE(20),2160);
     return rel(path);
   });
   const px=action?.medianX4kPx??action?.medianY4kPx;
   const detail=action?'배경 '+({left:'왼쪽',right:'오른쪽',up:'위',down:'아래'})[action.direction]+' '+Math.abs(px)+' px · 일치 '+action.agree+'/'+action.matches:
     i===0?'동일한 PLAYER 화면 두 장 확인':'시작 장면 두 장의 위치와 움직임 확인';
   return {op,label:labels[i],ids,begin,end,sources,detail};
 });
 return {n,resumed,steps,journal:rel(file),log:rel(join(run,'play.log.err'))};
}
if(import.meta.main){
 const [n,...args]=process.argv.slice(2);
 assert(!args.length);
 const data=await evidence(n);
 const json=JSON.stringify(data).replaceAll('<','\\u003c');
 const template=read(join(import.meta.dirname,'pilot-gallery.template.html')).toString();
 fresh(join(dir,'controls-'+n+'.html'),template.replace('/*DATA*/',()=>json));
 console.log({n,steps:data.steps.length,resumed:data.resumed,verifiedPng:data.steps.length*3});
}
