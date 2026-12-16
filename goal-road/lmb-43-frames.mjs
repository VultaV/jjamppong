// Read-only 42/43 report. "write" creates just its new HTML, "verify" checks exact bytes.
// The interactive canvas and paired rate cards are adapted from lmb-frames-view.mjs.
// The two captures have different INIs and were not visually aligned.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {sha} from './shadow-local.mjs';
import {stats} from './pilot-pair.mjs';
import {audit as review43} from './lmb-reflection-review.mjs';
import {audit as alignment} from './lmb-alignment40.mjs';
import {beforeIni,afterIni} from './lmb-reflection43.mjs';

const folder=n=>join(base,'reports/vram',n===42?'lmb-triple':'lmb-reflection');
export const file=join(folder(43),'frames-42-43.html');
const fmt=(n,d=2)=>n.toFixed(d);
const count=n=>n.toLocaleString('ko-KR');
const signed=(n,d=3)=>(n>0?'+':'')+fmt(n,d);
const alignmentHash='597a767cd7248d0e1bfce53759e0230d502d13d44bd14f0193c68101a689dc56';
function pinned(raw,hash){
 assert.equal(sha(raw),hash,'receipt changed');
 return JSON.parse(raw);
}

// Assign whole intervals by start time. No interpolation at the edges.
export function bins(times){
 const out=Array.from({length:6},()=>[]);
 let total=0;
 for(const us of times){
   assert(Number.isSafeInteger(us)&&us>0&&total<60000000);
   out[Math.floor(total/10000000)].push(us);
   total+=us;
 }
 assert(total>=60000000);
 return out.map(row=>stats(row,60));
}

export function guard(n,m,r){
 const samples=r.anchors.samples;
 assert.equal(r.anchors.mode,'Guard');
 assert.deepEqual(samples.map(x=>x.through),r.window.coveringIntervals.through);
 if(n===43)assert.deepEqual(m.rt,r.anchors);
 else assert.equal(n,42);
 const out={intervals:samples.length};
 for(const key of ['reads','changed','rejected']){
   assert(samples.every(s=>Number.isSafeInteger(s[key])&&s[key]>=0));
   out[key]=samples.reduce((sum,row)=>sum+row[key],0);
 }
 if(n===42)for(const k of Object.keys(out))assert.equal(out[k],m.rt.coveringMinute[k]);
 return out;
}

function trial(n,verified){
 const raw=k=>read(join(folder(n),k+'-'+n+'.json'));
 const outcome=pinned(raw('outcome'),n===42?
   '77b10b1770c461cf0482329dd0455d926234dd43cf272e8b6eec6c83841203fb':
   '23338787bbe1e6d1e545582b567f681cf6ec2b01cce8e73db202df4fcc0a7cc1');
 const metrics=pinned(raw('metrics'),n===42?
   '903daf9e19ab86f04e7702cfa3a3cf7b391c6fec7ab944c0d173014db14a667c':outcome.sha.metrics);
 const gpu=pinned(raw('gpu'),n===42?
   '784cd5bf424c6b83c9c07e5ffc4f3858e9144519fd4d5c32f1f0edfc9f560273':outcome.sha.gpu);
 const review=pinned(raw('review'),metrics.reviewSHA256);
 if(n===43)assert.deepEqual({review,metrics,gpu,outcome},verified);
 const id='lmb-pad-'+n,{req,run}=location(id),w=review.window;
 assert(outcome.completed&&review.id===id&&metrics.id===id&&gpu.id===id);
 assert.equal(review.exe,req.sha256);assert.equal(review.save,req.fullDigest);
 assert.equal(gpu.reviewSHA256,metrics.reviewSHA256);
 assert.deepEqual(gpu.window,metrics.window);
 assert(gpu.logSHA256===metrics.logSHA256&&metrics.logSHA256===review.logHash);
 assert(metrics.gpu.continuous&&gpu.card.frames===gpu.queues.graphics.framesWithKinds);
 assert(req.mode==='quality'&&req.rt==='hardware'&&req.fg===false&&req.cap===60);
 assert(req.requiredExtent==='2560x1440'&&req.memory.LARP_UPSCALER==='fsr');
 assert.deepEqual(req.output,[3840,2160]);
 const source=read(join(run,'frametimes.us'));
 assert.equal(sha(source),metrics.framesSHA256);
 const times=source.toString().trimEnd().split(/\r?\n/).slice(w.first-2,w.last-1).map(Number);
 assert.equal(sha(times.join('\n')+'\n'),w.traceHash);
 for(const [k,v] of Object.entries(stats(times,60)))assert.equal(w[k],v,k);
 const slow=times.map((us,i)=>({us,i})).sort((a,b)=>b.us-a.us).slice(0,w.low1Count).map(a=>a.i);
 assert.deepEqual(slow.map(i=>[w.first+i,times[i]]),review.slowest.map(x=>[x.frame,x.us]));
 assert(w.targetFps===60&&w.minLow1Fps===50&&!w.averageMeetsTarget&&!w.low1MeetsTarget);
 return {n,label:n===42?'반사 낮음 · Low':'반사 높음 · High',times,w,slow,parts:bins(times),rt:guard(n,metrics,review),
   gpu:metrics.gpu.meanPct,frames:gpu.card.frames,reports:gpu.card.reports,queue:gpu.queues.graphics.perFrame,
   digest:metrics.framesSHA256,exe:req.sha256,save:review.save,slots:req.slots,ini:n===42?beforeIni:afterIni};
}
export async function dataset(){
 const verified=await review43();
 const runs=[42,43].map(n=>trial(n,verified));
 const [a,b]=runs;
 assert.equal(a.exe,b.exe);assert.deepEqual(a.slots,b.slots);assert.notEqual(a.save,b.save);
 const check=pinned(read(join(folder(43),'alignment-42-43.json')),alignmentHash);
 assert.deepEqual(await alignment(['lmb-pad-42','lmb-pad-43']),check);
 const [pair]=check.pairs;
 assert(pair.status==='rejected'&&pair.detail===null&&pair.offsets.length===2);
 assert.deepEqual(check.inputs.map(x=>x.seed),runs.map(x=>x.save));
 return {runs,pair};
}

function summary(r,ref){
 const {n,label,w}=r;
 const metric=(title,k,goal,passed)=>`<div class="rate"><span>${title} · 목표 ${goal}</span>
  <div class="value">${fmt(w[k],3)} <small>FPS</small></div>
  <div class="bar"><i style="width:${Math.min(w[k]/goal*100,100)}%"></i></div>
  <p>${passed?'달성':fmt(goal-w[k],3)+' FPS 부족'}${ref?' · '+ref.n+'차 대비 '+signed(w[k]-ref.w[k]):''}</p></div>`;
 return `<article class="series${n}">
  <h2><i class="dot"></i>${n}차 &nbsp;${label}</h2>
  <div class="rates">${metric('평균','fps',60,w.averageMeetsTarget)}${metric('하위 1%','low1Fps',50,w.low1MeetsTarget)}</div>
  <div class="facts"><span>${count(w.frames)}프레임</span><span>평균 ${fmt(w.meanMs)} ms</span><span>최장 ${fmt(w.maxMs,3)} ms</span><span>GPU 3D ${fmt(r.gpu)}%</span></div>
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
   r.x=r.times.map(us=>{const start=t;t+=us;return start/1e6});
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
.series42{--color:#046a65}.series43{--color:#a34508}.dot{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:9px;background:var(--color)}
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

export {summary,chart,style};
export function html({runs,pair}){
 const [a,b]=runs;
 const graphData=runs.map(({n,times,slow,w})=>({n,times,slow,first:w.first}));
 const draw='('+chart.toString()+')('+JSON.stringify(graphData)+');';
 const title='반사 설정별 프레임 시간';
 return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Jjamppong</title><style>${style}.flag{padding:10px 14px;margin-bottom:14px;border-left:4px solid #ae5116;background:#fff1de;color:#673212}.section{margin:14px 0}.section p{margin:5px 0}.series42,.series43{color:var(--color)}article h2{color:#162c2f}.section td,.section th{padding:8px 11px}tbody tr:hover{background:#f2f5f3}</style></head><body><main>
<div class="mast"><span>JJAMPPONG &nbsp;/&nbsp; LMB</span><span>RX 9070 XT &nbsp; · &nbsp; 4K</span></div>
<header><div><h1>${title}</h1><p>정차 상태에서 시점 이동 · 60초 · 각 조건 1회</p></div>
<p>2560×1440 → 3840×2160<br>FSR Quality · 하드웨어 RT 켬 · 게임 내 FG 끔</p></header>
<p class="flag"><b>두 실행 모두 평균 60 FPS와 하위 1% 50 FPS 미달</b> · 캡처 정렬 실패로 화질 비교는 보류했습니다. 반사 설정별로 한 번씩 측정했으며, 관측된 차이의 원인은 확정할 수 없습니다.</p>
<section class="grid" aria-label="성능 목표와 측정 결과">${runs.map((r,i)=>summary(r,runs[i-1])).join('')}</section>
<section class="chart">
<h2>시간대별 프레임 간격</h2><p>낮을수록 빠릅니다. 점선은 60 FPS의 16.67 ms와 하위 1% 목표인 50 FPS의 20 ms입니다.</p>
<div class="tools"><nav id="ranges" aria-label="시간 범위"><button value="all">전체</button>
${Array.from({length:6},(_,i)=>'<button value="'+10*i+'">'+10*i+'–'+10*(i+1)+'초</button>').join('')}</nav>
<label><input id="tails" type="checkbox" checked>하위 1% 강조</label><label><input id="fit" type="checkbox">세로축 확대</label></div>
<canvas id="graph" aria-label="프레임별 처리 시간 그래프"></canvas>
<div class="cursor"><b id="stamp"></b>${runs.map(r=>'<span class="series'+r.n+'" id="read'+r.n+'"></span>').join('')}</div>
<input id="cursor" type="range" min="0" max="60" step="0.001" aria-label="경과 시간 선택">
<p>그래프를 짚거나 슬라이더를 움직여 프레임 번호와 시간을 확인하세요. 시간은 각 실행의 측정 시작 기준이며 두 장면의 시점은 다를 수 있습니다. 구간을 바꾸면 ${pair?runs[1].n+'차의 ':''}가장 긴 프레임을 먼저 표시합니다.</p>
</section>
<article class="section">
<h2>10초 구간별 평균과 하위 1%</h2>
<p>각 프레임이 시작한 구간에 전체 소요 시간을 넣었습니다. 구간별 하위 1%는 매번 새로 계산합니다. 그래프의 점은 60초 전체에서 선별한 프레임입니다.</p>
<div class="scroll"><table><thead><tr><th>경과 시간</th>${runs.map(r=>`<th class="series${r.n}">${r.n}차 평균 FPS</th><th>하위 1% FPS</th><th>프레임 수</th>`).join('')}</tr></thead>
<tbody>${a.parts.map((_,i)=>`<tr><th scope="row">${10*i}–${10*i+10}초</th>${runs.map(r=>`<td class="series${r.n}">${fmt(r.parts[i].fps,3)}</td><td>${fmt(r.parts[i].low1Fps,3)}</td><td>${r.parts[i].frames}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p>하위 1% FPS는 프레임 수의 1%를 올림해 가장 느린 프레임을 고르고 그 수를 소요 시간 합계(초)로 나눈 값입니다. 전체 60초에서 두 실행 각각 ${a.w.low1Count}개를 사용했습니다. 50 FPS는 잠정 목표입니다.</p>
</article>
<article class="section">
<h2>GPU 그래픽 큐의 작업별 시간</h2>
<p>측정 구간 안에 온전히 들어가는 보고만 사용했습니다. ${runs.map(r=>r.n+'차 '+r.reports+'개 보고 · '+count(r.frames)+'프레임').join(' / ')}</p>
<div class="scroll"><table><thead><tr><th>프레임당 시간</th><th class="series42">42차 Low</th><th class="series43">43차 High</th><th>43차 − 42차</th></tr></thead><tbody>
${Object.entries({total:'그래픽 큐 합계',draw:'그리기',compute:'컴퓨트',fsr:'FSR',layer:'호환 레이어',other:'기타'}).map(([k,v])=>`<tr><th scope="row">${v}</th><td>${fmt(a.queue[k],3)} ms</td><td>${fmt(b.queue[k],3)} ms</td><td>${signed(b.queue[k]-a.queue[k])} ms</td></tr>`).join('')}
</tbody></table></div>
<p>컴퓨트는 그래픽 큐 안의 작업입니다. 큐 합계에는 복사 큐의 시간과 제출 사이 대기가 포함되지 않습니다. 상단 GPU 3D는 Windows의 해당 프로세스 3D 엔진 사용률을 시간 가중 평균한 값입니다.</p>
</article>
<article class="section">
<h2>화면 비교가 보류된 이유</h2>
<p>같은 실행 파일과 같은 원본 저장 슬롯을 사용했습니다. 시작 시 기록된 품질 항목 23개 중 반사만 Low에서 High로 달랐습니다. 설정 파일이 달라 전체 입력 해시도 달라졌습니다.</p>
<p>두 실행 모두 조작 전 캡처를 재시도했고 지정 시간을 벗어났습니다. 촬영 시점은 월드 준비 후 경과 시간으로 추정했습니다. 두 쌍 모두 12개 검사 영역 중 1곳의 위치가 어긋났습니다.</p>
<div class="scroll"><table><thead><tr><th>조작 전 캡처</th><th>일치 영역</th><th>위치 이탈</th><th>시간 차이 추정 · 43차 − 42차</th></tr></thead><tbody>
${pair.offsets.map((o,i)=>`<tr><th scope="row">${i+1}번째</th><td>${o.matched} / 12</td><td>${o.displaced}</td><td>${fmt(o.min,1)} ~ ${fmt(o.max,1)} ms</td></tr>`).join('')}
</tbody></table></div>
<p>이 결과로 주행 중 성능, 수면 반사 개선, PS5 Pro와의 화질 차이나 장시간 안정성은 판단할 수 없습니다.</p>
</article>
<footer>
<details><summary>RT 검증과 프레임 분포</summary>
${runs.map(r=>`<p><b>${r.n}차</b> · 프레임 시간 99백분위 ${fmt(r.w.p99ms,3)} ms · 하위 1% ${r.w.low1Count}개 합계 ${fmt(r.w.low1Us/1000,3)} ms<br>측정과 겹치는 RT 보고 ${r.rt.intervals}개 전체 · 참조 ${count(r.rt.reads)} · 변경 ${count(r.rt.changed)} · 거절 ${r.rt.rejected}</p>`).join('')}
</details>
<details><summary>검증한 원본과 SHA-256</summary>
<p>공통 실행 파일 <code>${a.exe}</code><br>정렬 검사 <code>${alignmentHash}</code></p>
${runs.map(r=>`<p><b>${r.n}차</b> · ${r.w.first}–${r.w.last}프레임 · ${fmt(r.w.totalUs/1e6,6)}초<br>설정 파일 <code>${r.ini}</code><br>전체 입력 <code>${r.save}</code><br>프레임 원본 <code>${r.digest}</code><br>측정 구간 <code>${r.w.traceHash}</code></p>`).join('')}
</details></footer>
</main><script>${draw}</script></body></html>\n`;
}
if(import.meta.main){
 const [mode,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(mode)&&!rest.length);
 const content=html(await dataset());
 if(mode==='write')fresh(file,content);
 assert.equal(sha(read(file)),sha(content));
 console.log(file,sha(content));
}
