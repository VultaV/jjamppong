// node lmb-frames-view.mjs 17 [18] or 21 (24|25|26|28) or 29 (28|31|33|35|36|37|38|42) > report.html
// Closed local captures only. Embed raw intervals so the page also works offline.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {byEngine} from './pilot-quality.mjs';
import {location} from './pilot-review.mjs';
import {sha} from './shadow-local.mjs';
import {stats} from './pilot-pair.mjs';

const labels={'17':'Guard','18':'Guard + 복사 동기화','21':'GPU 계측 기준','24':'셰이더 곱셈 보호',
 '25':'간접광 이웃 픽셀 재사용','26':'그림자 후처리 공유','28':'GPU 복사 묶음 처리','29':'기존 복사 방식','31':'수면 조명 타일 분류 수정','33':'그림자 8레인 연산','35':'그림자 읽기 주소 계산 간소화','36':'연속 복사 횟수 계측','37':'그림자 마스크 조기 처리','38':'그림자 재질 분류','42':'LMB 화면 버퍼 3개'};
const modes={'17':'anchor','18':'copy','21':'profile','24':'exact','25':'profile','26':'profile','28':'profile','29':'profile','31':'profile','33':'profile','35':'profile','36':'c56obs','37':'profile','38':'profile','42':'triple'};
const fmt=(n,d=2)=>n.toFixed(d);
const count=n=>n.toLocaleString('ko-KR');
const signed=n=>(n>0?'+':'')+fmt(n);

function loadRun(n){
 const folder=join(base,'reports/vram','lmb-'+modes[n]);
 const receipt=read(join(folder,'review-'+n+'.json'));
 const review=JSON.parse(receipt),metrics=JSON.parse(read(join(folder,'metrics-'+n+'.json')));
 const id='lmb-pad-'+n,{req,run}=location(id);
 const w=review.window,raw=read(join(run,'frametimes.us'));
 assert.equal(review.id,id);
 assert.equal(metrics.id,id);
 assert.equal(sha(receipt),metrics.reviewSHA256,'review SHA-256 mismatch');
 assert.equal(sha(raw),metrics.framesSHA256,'full frametimes.us SHA-256 mismatch');
 assert.equal(metrics.logSHA256,review.logHash);
 assert.equal(review.exe,req.sha256);
 const profile=byEngine(review.exe);
 assert(profile&&profile.source===review.source&&profile.mode===modes[n]);
 if(['21','24','25','26','28','29','31','33','35','36','37','38','42'].includes(n)){
   assert.equal(Object.hasOwn(req,'waterSlice'),n==='31');
   assert.equal(Object.hasOwn(req,'waveShadow'),n==='33');
   assert.equal(Object.hasOwn(req,'boundedShift'),n==='35');
   assert.equal(Object.hasOwn(req,'maskCut'),n==='37');
   assert.equal(Object.hasOwn(req,'materialLookup'),n==='38');
   assert.equal(req.heapScatter,n==='28'?true:undefined);
   assert(!Object.hasOwn(req,'shaderProfile'));
   assert.equal(req.tracePreset,'gpu-groups');
   assert.equal(req.memory.JJAM_LMB_ZERO_PRODUCT,n==='24'?'1':undefined);
   assert.equal(Object.hasOwn(req,'quadReuse'),n==='25');
   assert.equal(Object.hasOwn(req,'sharedHit'),n==='26');
 }
 assert.equal(req.cardSnapshot===true,n==='18');
 assert.equal(review.save,req.fullDigest);
 assert.equal(review.anchors.mode,'Guard');
 assert.equal(req.anchorMode,'Guard');
 assert(req.mode==='quality'&&req.rt==='hardware'&&req.fg===false&&req.cap===60);
 assert(req.requiredExtent==='2560x1440'&&req.memory.LARP_UPSCALER==='fsr');
 assert.deepEqual(req.output,[3840,2160]);
 assert(w.targetFps===60&&w.minLow1Fps===50);
 for(const key of ['first','last','frames','fps','startUtc','endUtc'])assert.equal(metrics.window[key],w[key]);
 assert(Number.isSafeInteger(w.first)&&w.first>=2&&w.last-w.first+1===w.frames);
 const times=raw.toString().trimEnd().split(/\r?\n/).slice(w.first-2,w.last-1).map(Number);
 assert.equal(sha(times.join('\n')+'\n'),w.traceHash,'window SHA-256 mismatch');
 for(const [key,value] of Object.entries(stats(times,60)))assert.equal(w[key],value,key);
 assert(w.totalUs>=60000000&&w.totalUs-times.at(-1)<60000000);
 assert.equal(w.low1Us,metrics.tail.totalUs);
 assert.equal(w.low1Count,metrics.tail.count);
 assert.equal(w.low1Fps,metrics.tail.low1Fps);
 const slow=times.map((us,i)=>({us,i})).sort((a,b)=>b.us-a.us).slice(0,w.low1Count);
 assert.deepEqual(slow.map(({i,us})=>[i+w.first,us]),review.slowest.map(x=>[x.frame,x.us]));
 const {beforeCoverage:before,coveringMinute:during}=metrics.rt;
 assert(before.through+1===during.first&&during.first<=w.first&&during.through>=w.last);
 assert.equal(during.intervals,review.anchors.samples.length);
 for(const key of ['reads','changed','rejected']){
   assert.equal(during[key],review.anchors.samples.reduce((s,row)=>s+row[key],0));
 }
 assert(metrics.gpu.continuous&&Number.isFinite(metrics.gpu.meanPct));
 assert([req.sha256,review.save].every(v=>/^[A-Fa-f0-9]{64}$/.test(v)));
 return {n,label:labels[n],w,times,slow:slow.map(x=>x.i),before,during,gpu:metrics.gpu.meanPct,
  digest:metrics.framesSHA256,exe:req.sha256,save:review.save};
}

function summary(r,ref){
 const {n,label,w}=r;
 const metric=(title,k,goal,passed)=>`<div class="rate"><span>${title} · 목표 ${goal}</span>
  <div class="value">${fmt(w[k])} <small>FPS</small></div>
  <div class="bar"><i style="width:${Math.min(w[k]/goal*100,100)}%"></i></div>
  <p>${passed?'달성':fmt(goal-w[k])+' FPS 부족'}${ref?' · '+ref.n+'차 대비 '+signed(w[k]-ref.w[k]):''}</p></div>`;
 return `<article class="series${n}">
  <h2><i class="dot"></i>${n}차 &nbsp;${label}</h2>
  <div class="rates">${metric('평균','fps',60,w.averageMeetsTarget)}${metric('하위 1%','low1Fps',50,w.low1MeetsTarget)}</div>
  <div class="facts"><span>${count(w.frames)}프레임</span><span>평균 ${fmt(w.meanMs)} ms</span><span>최장 ${fmt(w.maxMs,3)} ms</span><span>GPU 3D ${fmt(r.gpu)}%</span></div>
 </article>`;
}

function diagnostics(r){
 const {w,n,before,during}=r;
 const row=(title,x)=>`<tr><th scope="row">${title}<small>${count(x.first)}–${count(x.through)}프레임</small></th>
   <td>${count(x.reads)}</td><td>${count(x.changed)}</td><td class="${x.rejected?'warn':''}">${count(x.rejected)}</td><td class="${x.siteDrops?'warn':''}">${count(x.siteDrops)}</td></tr>`;
 return `<article class="series${n}"><h2><i class="dot"></i>${n}차 &nbsp;${r.label}</h2>
 <p>가장 느린 ${w.low1Count}프레임에 총 <b>${fmt(w.low1Us/1000,3)} ms</b>가 걸렸습니다. 이 구간의 평균은 ${fmt(w.low1Us/w.low1Count/1000,3)} ms입니다.</p>
 <div class="scroll"><table><thead><tr><th>RT 집계 구간</th><th>참조</th><th>변경</th><th>거절</th><th>누락</th></tr></thead>
 <tbody>${row('측정 전',before)}${row('측정 포함',during)}</tbody></table></div>
 </article>`;
}


// Serialized as a closure-free browser script. No network or filesystem access.
function chart(runs){
 const byId=id=>document.getElementById(id);
 const graph=byId('graph'),ctx=graph.getContext('2d'),slider=byId('cursor');
 const palette=['#046a65','#a34508'];
 let from=0,to=60,pos=0,plot;
 runs.forEach(r=>{
   let t=0;
   r.x=r.times.map(us=>{const start=t;t+=us/1e6;return start});
   r.tail=new Set(r.slow);
 });
 function layout(){
   const width=graph.clientWidth,height=graph.clientHeight,scale=window.devicePixelRatio||1;
   graph.width=Math.round(width*scale);graph.height=Math.round(height*scale);
   ctx.setTransform(scale,0,0,scale,0,0);
   let min=Infinity,max=0;
   for(const r of runs)for(let i=0;i<r.times.length;i++){
     if(r.x[i]<from||r.x[i]>=to)continue;
     min=Math.min(min,r.times[i]/1000);max=Math.max(max,r.times[i]/1000);
   }
   const fit=byId('fit').checked;
   const floor=fit?Math.floor(min)-1:Math.min(15,Math.floor(min)-1);
   const ceiling=Math.max(fit?0:21,Math.ceil(max)+1);
   const l=44,span=width-l-23;
   const x=t=>l+(t-from)/(to-from)*span,y=ms=>height-28-(ms-floor)/(ceiling-floor)*(height-52);
   plot={l,span,x,y};
   ctx.font='12px system-ui';ctx.lineWidth=1;
   const line=(a,b,c,d)=>{ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.stroke()};
   ctx.textAlign='center';ctx.strokeStyle='#e4e8e5';ctx.fillStyle='#526562';
   const steps=to-from===60?(width<500?3:6):(width<500?2:5);
   for(let i=0;i<=steps;i++){
     const t=from+(to-from)*i/steps;
     line(x(t),24,x(t),height-28);ctx.fillText(t+'초',x(t),height-8);
   }
   ctx.textAlign='right';ctx.fillText('ms',l-10,13);
   const inc=Math.ceil((ceiling-floor)/6);
   for(let ms=Math.ceil(floor/inc)*inc;ms<=ceiling;ms+=inc){
     if(!fit&&(Math.abs(ms-1000/60)<inc*0.6||Math.abs(ms-20)<inc*0.6))continue;
     line(l,y(ms),l+span,y(ms));ctx.fillText(ms,l-10,y(ms)+4);
   }
   if(!fit){
     let prev=Infinity;
     for(const ms of [1000/60,20]){
       ctx.strokeStyle='#819390';ctx.setLineDash([4,5]);line(l,y(ms),l+span,y(ms));ctx.setLineDash([]);
       if(prev-y(ms)>16){ctx.fillText(ms===20?'20':'16.67',l-7,y(ms)+4);prev=y(ms)}
     }
   }
   runs.forEach((r,j)=>{
     ctx.strokeStyle=palette[j];ctx.lineWidth=1.15;
     ctx.globalAlpha=byId('tails').checked?0.33:(runs.length>1?0.7:0.92);
     ctx.beginPath();
     for(let i=0;i<r.x.length;i++)if(r.x[i]>=from&&r.x[i]<to)ctx.lineTo(x(r.x[i]),y(r.times[i]/1000));
     ctx.stroke();ctx.globalAlpha=1;
     if(byId('tails').checked)for(const i of r.slow){
       if(r.x[i]<from||r.x[i]>=to)continue;
       ctx.fillStyle=palette[j];ctx.beginPath();ctx.arc(x(r.x[i]),y(r.times[i]/1000),3.6,0,Math.PI*2);ctx.fill();
     }
   });
   ctx.strokeStyle='#172d30';ctx.lineWidth=1;line(x(pos),19,x(pos),height-28);
   byId('stamp').textContent=pos.toFixed(3)+'초';
   runs.forEach((r,j)=>{
     const i=r.x.findLastIndex(t=>t<=pos);
     const ms=r.times[i]/1000;
     byId('read'+r.n).textContent=r.n+'차 · '+(r.first+i)+'번 · '+ms.toFixed(3)+' ms'+(r.tail.has(i)?' · 하위 1%':'');
     ctx.fillStyle=palette[j];ctx.strokeStyle='#fff';ctx.lineWidth=1.6;
     ctx.beginPath();ctx.arc(x(pos),y(ms),5,0,Math.PI*2);ctx.fill();ctx.stroke();
   });
 }
 function seek(value){
   pos=Math.max(from,Math.min(value,to-.001));slider.value=String(pos);
   layout();
 }
 function range(btn){
   from=Number(btn.value);to=from+(btn.value==='all'?60:10);
   if(btn.value==='all'){from=0;to=60}
   for(const b of document.querySelectorAll('#ranges button'))b.setAttribute('aria-pressed',String(b===btn));
   slider.min=from;slider.max=to-.001;
   const r=runs.at(-1);
   const i=r.x.reduce((best,x,i)=>x>=from&&x<to&&(best<0||r.times[i]>r.times[best])?i:best,-1);
   seek(i<0?from:r.x[i]+.0005);
 }
 function move(ev){
   const fraction=(ev.clientX-graph.getBoundingClientRect().left-plot.l)/plot.span;
   seek(from+fraction*(to-from));
 }
 graph.onpointermove=move;graph.onpointerdown=move;
 byId('tails').onchange=layout;byId('fit').onchange=layout;
 slider.oninput=()=>seek(+slider.value);
 const choices=document.querySelectorAll('#ranges button');
 choices.forEach(btn=>btn.onclick=()=>range(btn));
 window.addEventListener('resize',layout);
 range(choices[0]);
}


const style=`
*{box-sizing:border-box}body{background:#f5f5f0;color:#162c2f;font:15px/1.6 system-ui,"Malgun Gothic",sans-serif;font-variant-numeric:tabular-nums;word-break:keep-all;margin:0}
main{max-width:1140px;margin:auto;padding:30px 24px 44px}
.mast,header,.tools,.cursor,.facts,nav{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.mast{border-bottom:1px solid #bccac5;padding-bottom:10px;font:700 12px ui-monospace,monospace;letter-spacing:.1em;color:#425c5c}
header{padding:22px 0}h1,h2,p{margin:0}h1{font-size:clamp(26px,4.3vw,42px);letter-spacing:-.055em;line-height:1.28}
h2{font-size:17px;letter-spacing:-.025em}p,.facts,footer,.tools,nav,small,summary{font-size:13px;color:#526561}
.series17,.series21,.series29{--color:#046a65}.series18,.series24,.series25,.series26,.series28{--color:#a34508}.dot{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:9px;background:var(--color)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(435px,100%),1fr));gap:14px}
article,.chart{border:1px solid #d6dfdb;background:#fff;padding:20px 22px;border-radius:16px}
.rates{display:grid;grid-template-columns:1fr 1fr;gap:24px;padding:15px 0;border-bottom:1px solid #e5e9e6}
.rate span{font-weight:650;font-size:14px}.value{font-size:clamp(26px,5vw,42px);line-height:1.25;font-weight:720;color:var(--color);letter-spacing:-.045em}
small{letter-spacing:0;font-weight:500}.bar{height:6px;background:#e8edeb;border-radius:8px;margin:10px 0 5px}.bar i{display:block;background:var(--color);border-radius:8px;height:100%}
.facts{margin-top:10px;justify-content:flex-start;gap:5px 18px}.chart{margin:14px 0}
label,button,summary{cursor:pointer}label{white-space:nowrap}input{accent-color:#046a65}
.tools{justify-content:flex-start;margin:12px 0}nav{gap:4px;margin-right:auto}
button{border-radius:7px;border:1px solid #d6dfdb;font:inherit;background:#fff;padding:5px 10px;color:#324946}
button[aria-pressed=true]{background:#183b3c;border-color:#183b3c;color:white}button:hover{border-color:#046a65}
canvas{width:100%;height:280px;display:block;touch-action:pan-y;cursor:crosshair}
.cursor{justify-content:flex-start;background:#f2f5f3;border-radius:8px;font-weight:650;font-size:14px;padding:10px 14px;gap:6px 20px}
.cursor span{color:var(--color)}#cursor{width:100%;margin:10px 0}article p{margin-top:6px}
table{width:100%;border-collapse:collapse;text-align:right;font-size:14px;white-space:nowrap}
.scroll{overflow-x:auto;margin-top:12px}th,td{padding:7px 5px;border-top:1px solid #e4eae7}
th{font-size:13px;font-weight:550}th:first-child{text-align:left}th small{display:block;font-size:11px}
.warn{color:#a34508;font-weight:700}footer{margin-top:14px;padding:0 4px}details{margin-top:10px}summary{font-weight:650}code{word-break:break-all}
@media(max-width:600px){main{padding:16px 10px 32px}article,.chart{padding:14px}.rates{gap:13px}.rate span{font-size:12px}.rate p,.facts{font-size:12px}canvas{height:248px}.mast{font-size:10px}button{padding:5px 7px}.cursor{font-size:13px;display:grid}}
@media print{body{background:#fff}.tools,.cursor,input{display:none}article,.chart{break-inside:avoid}}
`;

function html(runs){
 const pair=runs.length===2;
 const graphData=runs.map(({n,times,slow,w})=>({n,times,slow,first:w.first}));
 const draw='('+chart.toString()+')('+JSON.stringify(graphData)+');';
 const sameDisk=runs[0].n==='29';
 const title=runs[0].n==='21'||sameDisk?runs[1].label+' 시험의 프레임 시간':pair?'복사 동기화 전후의 프레임 시간':'17차 프레임 시간';
 return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Jjamppong</title><style>${style}${['31','33','35','36','37','38','42'].includes(runs[1]?.n)?'.series'+runs[1].n+'{--color:#a34508}':''}</style></head><body><main>
<div class="mast"><span>JJAMPPONG &nbsp;/&nbsp; LMB</span><span>RX 9070 XT &nbsp; · &nbsp; 4K</span></div>
<header><div><h1>${title}</h1><p>고정 위치에서 좌우 시점 이동 · 60초 · 각 조건 1회</p></div>
<p>2560×1440 → 3840×2160<br>FSR Quality · 하드웨어 RT 켬 · FG 끔</p></header>
<section class="grid" aria-label="성능 목표와 측정 결과">${runs.map((r,i)=>summary(r,runs[i-1])).join('')}</section>
<section class="chart">
<h2>시간대별 프레임 간격</h2><p>낮을수록 빠릅니다. 점선은 60 FPS의 16.67 ms와 하위 1% 목표인 50 FPS의 20 ms입니다.</p>
<div class="tools"><nav id="ranges" aria-label="시간 범위"><button value="all">전체</button>
${Array.from({length:6},(_,i)=>'<button value="'+10*i+'">'+10*i+'–'+10*(i+1)+'초</button>').join('')}</nav>
<label><input id="tails" type="checkbox" checked>하위 1% 강조</label><label><input id="fit" type="checkbox">세로축 확대</label></div>
<canvas id="graph" aria-label="프레임별 처리 시간 그래프"></canvas>
<div class="cursor"><b id="stamp"></b>${runs.map(r=>'<span class="series'+r.n+'" id="read'+r.n+'"></span>').join('')}</div>
<input id="cursor" type="range" min="0" max="60" step="0.001" aria-label="경과 시간 선택">
<p>그래프를 짚거나 슬라이더를 움직여 프레임 번호와 시간을 확인하세요. 구간을 바꾸면 ${pair?runs[1].n+'차의 ':''}가장 긴 프레임을 먼저 표시합니다.</p>
</section>
<div class="grid">${runs.map(diagnostics).join('')}</div>
<footer><p>하위 1% FPS는 전체 프레임 수의 1%를 올림해 가장 느린 순서로 고른 뒤, 그 수를 해당 프레임의 소요 시간 합계(초)로 나눴습니다. 50 FPS는 이 시험에 정한 잠정 목표입니다.</p>
<p>RT 카운터는 약 10초씩 집계합니다. 측정 포함 행은 60초와 겹치는 보고 구간 전체입니다. 참조 거절과 실행 지점 누락은 따로 셉니다. GPU 3D는 해당 프로세스의 Windows 3D 엔진 사용률을 시간 가중 평균한 값입니다.</p>
<p>${pair?'같은 세이브로 시험했지만 두 실행의 장면과 부하가 다를 수 있습니다. ':''}${sameDisk?(runs[1].n==='31'?'29차와 31차':runs[1].n==='33'?'29차와 33차':runs[1].n==='35'?'29차와 35차':runs[1].n==='36'?'29차와 36차':runs[1].n==='37'?'29차와 37차':runs[1].n==='42'?'29차와 42차':runs[1].n==='38'?'29차와 38차':'28차와 29차')+' 모두 D 드라이브에 같은 초기 캐시를 복제했습니다. ':runs.some(r=>r.n==='28')?'21차는 C 드라이브, 28차는 D 드라이브에 같은 초기 캐시를 복제했습니다. ':''}이 결과만으로 주행 성능이나 화질, 장시간 안정성을 판단할 수 없습니다.</p>
<details><summary>측정 구간과 SHA-256</summary>${runs.map(r=>`<p><b>${r.n}차</b> · ${r.w.first}–${r.w.last}프레임 · ${fmt(r.w.totalUs/1e6,3)}초<br>실행 파일 <code>${r.exe}</code><br>프레임 원본 <code>${r.digest}</code></p>`).join('')}</details></footer>
</main><script>${draw}</script></body></html>\n`;
}
if(import.meta.main){
 const ids=process.argv.slice(2);
 assert(['17','17,18','21,24','21,25','21,26','21,28','29,28','29,31','29,33','29,35','29,36','29,37','29,38','29,42'].includes(ids.join(','))&&ids.every(id=>Object.hasOwn(modes,id)),'usage: node lmb-frames-view.mjs 17 [18] or 21 (24|25|26|28) or 29 (28|31|33|35|36|37|38|42)');
 if(ids[1]==='42'){
   const {audit}=await import('./lmb-triple-review.mjs');
   const result=await audit();
   assert.equal(result.completed,true);
   assert.deepEqual(result,JSON.parse(read(join(base,'reports/vram/lmb-triple/outcome-42.json'))));
 }else if(ids[1]==='24'){
   const {report24}=await import('./lmb-exact-review.mjs');
   assert.deepEqual(await report24(),JSON.parse(read(join(base,'reports/vram/lmb-exact/validation.json'))));
 }else if(ids[1]==='36'){
   const {report}=await import('./lmb-c56obs-review.mjs');
   assert.deepEqual(await report(),JSON.parse(read(join(base,'reports/vram/lmb-c56obs/result.json'))));
 }else if(ids[1]==='38'){
   const {compare}=await import('./lmb-material-review.mjs');
   assert.deepEqual(await compare(),JSON.parse(read(join(base,'reports/vram/lmb-profile/material-29-38.json'))));
 }else if(ids[1]==='37'){
   const {compare}=await import('./lmb-mask-review.mjs');
   assert.deepEqual(await compare(),JSON.parse(read(join(base,'reports/vram/lmb-profile/mask-29-37.json'))));
 }else if(ids[1]==='35'){
   const {compare}=await import('./lmb-shift-review.mjs');
   assert.deepEqual(await compare(),JSON.parse(read(join(base,'reports/vram/lmb-profile/shift-29-35.json'))));
 }else if(ids[1]==='33'){
   const {compare}=await import('./lmb-wave-review.mjs');
   assert.deepEqual(await compare(),JSON.parse(read(join(base,'reports/vram/lmb-profile/wave-29-33.json'))));
 }else if(ids[1]==='31'){
   const {waterReview}=await import('./lmb-water-review.mjs');
   assert.deepEqual(await waterReview(),JSON.parse(read(join(base,'reports/vram/lmb-profile/water-29-31.json'))));
 }else if(ids[1]==='28'){
   const {scatterReport}=await import('./lmb-scatter-review.mjs');
   const file=ids[0]==='29'?'scatter-d-28.json':'scatter-28.json';
   assert.deepEqual(await scatterReport(+ids[0]),JSON.parse(read(join(base,'reports/vram/lmb-profile',file))));
 }else if(ids[0]==='21'){
   const {pairReport}=await import('./lmb-quad-review.mjs');
   const file=ids[1]==='25'?'quad-25.json':'hit-26.json';
   assert.deepEqual(await pairReport(+ids[1]),JSON.parse(read(join(base,'reports/vram/lmb-profile',file))));
 }
 const runs=ids.map(loadRun);
 assert(runs.every(r=>r.save===runs[0].save),'different save fixtures');
 if(ids[1]==='42')runs[0].label='기존 화면 표시';
 if(ids[1]==='31')runs[0].label='기존 수면 조명 분류';
 if(ids[1]==='36')runs[0].label='기존 동기화';
 if(ids[1]==='33'||ids[1]==='35'||ids[1]==='37'||ids[1]==='38')runs[0].label='기존 그림자 연산';
 process.stdout.write(html(runs));
}
