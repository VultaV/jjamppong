// Rebuild from each independent receipt and its own present stream. No interpolated FPS.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {stats} from './pilot-pair.mjs';
import {location} from './pilot-review.mjs';
import {audit as fsr} from './lmb-unprofiled47-review.mjs';
import {audit as native} from './lmb-native48-review.mjs';
const lab=join(base,'reports/vram','lmb-native48');
export const file=join(lab,'targets-47-48.html');
export function slices(times,cap){
 const bins=Array.from({length:6},()=>[]);
 let us=0;
 for(const dt of times){
   assert(us<60000000);
   bins[Math.floor(us/10000000)].push(dt); us+=dt;
 }
 assert(us>=60000000&&bins.every(row=>row.length>=100));
 return [times,...bins].map(row=>({w:stats(row,cap),met:row.filter(dt=>dt*cap<=1e6).length}));
}
export async function data(){
 const out=[];
 for(const [i,cap,audit] of [[47,60,fsr],[48,30,native]]){
   const obj=await audit(),o=obj.outcome,w=o.window;
   for(const [key,value] of Object.entries(obj)){
     assert.deepEqual(JSON.parse(read(join(i===47?join(lab,'../lmb-unprofiled47'):lab,key+'-'+i+'.json'))),value);
   }
   assert.equal(w.targetFps,cap);
   assert.equal(o.detailedGpuTiming,false);
   assert(o.display.length && o.display.every(x=>x.fg===0&&x.width===3840&&x.height===2160));
   assert.equal(o.matchedScene,false);
   const raw=read(join(location('lmb-pad-'+i).run,'frametimes.us'));
   assert.equal(sha(raw),obj.metrics.framesSHA256);
   const times=raw.toString().trimEnd().split(/\r?\n/).slice(w.first-2,w.last-1).map(Number);
   assert.equal(sha(times.join('\n')+'\n'),w.traceHash);
   const parts=slices(times,cap);
   for(const [key,value] of Object.entries(parts[0].w))assert.equal(w[key],value,key);
   out.push({i,cap,parts,gpu:o.gpu3dPct,head:w.coveringIntervals.minHeadroomGiB});
 }
 return out;
}
const fmt=(x,d=2)=>x.toFixed(d);
function rate(value,target,pass){
 return '<td><strong>'+fmt(value)+'</strong> / '+target+'<div class="bar"><span class="'+(pass?'ok':'miss')+'" style="width:'+fmt(Math.min(100,100*value/target))+'%"></span></div>'+(pass?'충족':'미달')+'</td>';
}
function row({i,cap,parts,gpu,head},n){
 const {w,met}=parts[n],extra=w.totalUs/(1000*w.frames)-1000/cap;
 return `<tr><th scope="row"><a href="${i===47?'../lmb-unprofiled47/':''}RESULT.md">${i}차 · ${i===47?'FSR Quality':'네이티브'}</a><small>반사 ${i===47?'높음':'낮음'}</small></th>
 ${rate(w.fps,cap,w.averageMeetsTarget)}${rate(w.low1Fps,w.minLow1Fps,w.low1MeetsTarget)}
 <td>${fmt(w.meanMs)}<small>${extra>0?'+':''}${fmt(extra)} ms</small></td><td>${fmt(w.p99ms)}<small>최대 ${fmt(w.maxMs)}</small></td>
 <td>${met} / ${w.frames}<small>기준 ${fmt(1000/cap)} ms</small></td></tr>`;
}
export function page(rows){
 const labels=['전체 60초',...Array.from({length:6},(_,i)=>10*i+'–'+10*(i+1)+'초')];
 return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>4K 실측 · 47–48차</title><style>
*{box-sizing:border-box}body{margin:0;background:#10161e;color:#f3f7fb;font:16px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1060px;margin:auto;padding:clamp(16px,4vw,50px)}b,a{color:#80d3ff}h1{font-size:clamp(25px,4vw,42px);letter-spacing:-.05em;margin:12px 0}
h2{font-size:20px;margin:30px 0 10px}p,small{color:#b5c5d4}small{display:block;margin-top:4px}
table{border-collapse:collapse;min-width:800px;width:100%;background:#182430}td,th{padding:16px 12px;text-align:right;border-bottom:1px solid #364656}
th:first-child{text-align:left}thead{font-size:14px;color:#c9d9e7}strong{font-size:21px}.bar{background:#435060;height:6px;margin:7px 0}.bar span{display:block;height:6px}.ok{background:#45d6ae}.miss{background:#f5ac63}
input{position:absolute;opacity:0;width:1px;height:1px}label{display:inline-block;background:#263747;padding:8px 12px;border-radius:6px;margin:4px 3px 4px 0;cursor:pointer}
input:focus-visible+label{outline:3px solid white;outline-offset:2px}input:checked+label{background:#96ddff;color:#10202b}
section{display:none;overflow:auto;margin:12px 0}caption{text-align:left;padding:12px;background:#213142}
${labels.map((_,n)=>'#t'+n+':checked~#v'+n+'{display:block}').join('')}
</style><main><b>JJAMPPONG　/　RX 9070 XT　/　2026.12.16</b><h1>4K에서 목표까지 남은 프레임 시간</h1>
<p>두 실행 모두 하드웨어 RT를 켰고 FG와 상세 GPU 계측을 껐습니다. 구도와 반사 설정이 달라 각 모드의 목표 달성 여부만 비교합니다.</p>
<h2>측정 구간</h2>
${labels.map((l,n)=>'<input type="radio" name="slice" id="t'+n+'" '+(n?'':'checked')+'><label for="t'+n+'">'+l+'</label>').join('')}
${labels.map((l,n)=>'<section id="v'+n+'"><table><caption>'+l+' · 실측 / 기준</caption><thead><tr><th>출력 3840×2160</th><th>평균 FPS</th><th>하위 1% FPS</th><th>평균 ms<br>목표와 차이</th><th>P99 ms</th><th>시간 충족 / 전체</th></tr></thead><tbody>'+rows.map(r=>row(r,n)).join('')+'</tbody></table></section>').join('')}
<p>하위 1%는 구간별로 가장 느린 프레임 수를 올림해 평균 시간을 구한 뒤 FPS로 환산했습니다. 50·25 FPS는 잠정 기준입니다. 각 프레임의 시작 시각으로 구간을 나눠 마지막 구간에 60초를 넘긴 마지막 프레임까지 포함했습니다.</p>
<h2>전체 구간에서 관측한 GPU 부하</h2>
${rows.map(r=>'<p>'+r.i+'차　프로세스 3D 사용률 평균 <b>'+fmt(r.gpu)+'%</b> · 측정 구간과 겹친 보고서의 최소 VRAM 예산 여유 <b>'+fmt(r.head,3)+' GiB</b></p>').join('')}
<p>각 실행은 60초 카메라 시험 1회입니다. 장거리 주행, PS5 Pro와의 화질 비교, 공식 PortWatch 채점은 포함하지 않습니다.</p>
</main></html>\n`;
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op));
 const rows=await data(),content=page(rows);
 if(op==='write')fresh(file,content);
 assert.equal(sha(read(file)),sha(content));
 console.log(sha(content),rows.map(r=>r.parts.map(p=>[p.w.fps,p.w.low1Fps,p.met])));
}

