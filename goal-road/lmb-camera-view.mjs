// Link to unmodified captures, never export the screenshots or upload telemetry.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {plan} from './lmb-camera-stages.mjs';
const dir=join(base,'reports/vram/lmb-material');
export function series(){
 const rows=JSON.parse(read(join(dir,'camera.json'))).records;
 const trials=[29,31,32,37,38],plans=trials.map(plan),seen=new Set();
 const frameLink=(n,s)=>{
   const p=plans[trials.indexOf(n)];
   assert(Number.isInteger(s.frame)&&p.phases.some(f=>f.frame===s.frame&&f.seq===s.seq&&f.action===s.action));
   const path=join(p.frames,'frame-'+s.frame+'.png');
   if(!seen.has(path)){assert.equal(sha(read(path)),s.digest);seen.add(path);}
   return pathToFileURL(path).href;
 };
 const byRun={};
 for(const n of trials.slice(1)){
   const list=rows.filter(q=>q.to==='lmb-pad-'+n);
   assert.equal(list.length,6);
   byRun[n]=list.map((r,i)=>{
     const {ref:a,trial:b,checks,summary}=r;
     assert(a.seq===i+2&&a.seq===b.seq&&r.from==='lmb-pad-29');
     assert(r.status==='rejected'&&!r.detail&&checks.length===12);
     return {a:frameLink(29,a),b:frameLink(n,b),matched:summary.matched,shift:summary.displaced,
       zones:checks.map(c=>({rect:c.rect,dx:c.geometry.best?.dx??null,dy:c.geometry.best?.dy??null,
         state:c.exposure.reason?'light':c.matched?'same':'miss'}))};
   });
 }
 assert.equal(seen.size,30);
 return byRun;
}

function client(){
 const el=id=>document.getElementById(id);
 const run=el('run'),stage=el('stage'),slider=el('slice'),box=el('box');
 const words={same:'형태 일치',miss:'위치 또는 형태 차이',light:'조명 또는 움직임 차이'};
 const data=JSON.parse(el('data').textContent);
 let token=0;
 function slide(){
   box.style.setProperty('--split',slider.value+'%');
   el('pc').textContent=slider.value+'%';
 }
 async function render(){
   const seq=++token;
   const q=data[run.value][stage.value];
   el('value').textContent=q.matched+' / 12';
   el('shift').textContent=String(q.shift);
   el('left').href=q.a;el('right').href=q.b;
   el('right').textContent=run.value+'차 원본 ↗';el('tag').textContent=run.value+'차';
   el('status').textContent='4K 원본을 읽고 있습니다.';
   const pair=[new Image(),new Image()];
   pair[0].src=q.a;pair[1].src=q.b;
   try{
     await Promise.all(pair.map(i=>i.decode()));
     if(seq!==token)return;
     if(pair.some(i=>i.naturalWidth!==3840||i.naturalHeight!==2160))throw new Error();
     el('base').src=q.a;el('alt').src=q.b;
     const zones=el('zones');
     zones.replaceChildren();
     for(const z of q.zones){
       const [x,y,w,h]=z.rect,d=document.createElement('div');
       d.className=z.state;
       d.style.cssText='left:'+x/38.4+'%;top:'+y/21.6+'%;width:'+w/38.4+'%;height:'+h/21.6+'%';
       d.title=words[z.state]+(z.dx===null?'':' · 추정 오프셋 ('+z.dx+', '+z.dy+') px');
       zones.append(d);
     }
     el('status').textContent='4K 원본 · 위치 보정 없음 · 전체 화질 판정 보류';
     box.classList.remove('loading');
   }catch{
     if(seq===token){box.classList.add('loading');el('status').textContent='로컬 원본 경로와 드라이브 연결을 확인하세요.';}
   }
 }
 for(const item of [run,stage])item.addEventListener('change',()=>{box.classList.add('loading');render();});
 slider.addEventListener('input',slide);
 el('grid').addEventListener('change',event=>{el('zones').hidden=!event.target.checked;});
 function move(e){
   const rect=box.getBoundingClientRect();
   slider.value=Math.round(Math.max(0,Math.min(1,(e.clientX-rect.x)/rect.width))*100);
   slide();
 }
 box.addEventListener('pointerdown',e=>{box.setPointerCapture(e.pointerId);move(e);});
 box.addEventListener('pointermove',e=>{if(box.hasPointerCapture(e.pointerId))move(e);});
 slide();render();
}
export function page(){
 const template=read(join(base,'goal-road/lmb-camera.template.html')).toString();
 return template.replace('<!--data-->',()=>JSON.stringify(series()).replaceAll('<','\\u003c'))
   .replace('/*client*/',()=>'('+client.toString()+')()');
}
if(import.meta.main){
 const [cmd,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(cmd)&&!rest.length);
 const html=page(),path=join(dir,'camera.html');
 if(cmd==='write')fresh(path,html);
 assert.equal(read(path).toString(),html);
 console.log('30 linked originals, 24 fixed pairs');
}
