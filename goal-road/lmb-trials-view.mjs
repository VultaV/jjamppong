// node lmb-trials-view.mjs [17 18 19 [20]] > trials.html
// Closed recordings only. The browser receives frame intervals, no game paths or logs.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read,base} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {byEngine} from './pilot-quality.mjs';
import {readRates} from './lmb-lab-rates.mjs';
import {gpuUsage} from './lmb-anchor-metrics.mjs';
import {sha} from './shadow-local.mjs';

const builds={
  17:['anchor','RT 참조 보호 (기준)','#007367'],
  18:['copy','복사 동기화','#a54709'],
  19:['native','네이티브 4K','#5e4cc2'],
  20:['retain','업로드 버퍼 중복 보관 감소','#ae3067']
};
function trial(n){
  const r=readRates(n),{run,req}=location(r.id);
  const [mode,name,color]=builds[n];
  assert.equal(byEngine(req.sha256).mode,mode);
  assert.equal(r.build,mode);
  assert.equal(req.retainUploads===true,mode==='retain');
  assert.equal(req.cardSnapshot===true,mode==='copy');
  const native=mode==='native';
  assert.equal(r.render,native?'3840x2160':'2560x1440');
  assert.equal(r.local.targetFps,native?30:60);
  const folder=join(base,'reports/vram/lmb-'+mode);
  const m=JSON.parse(read(join(folder,'metrics-'+n+'.json')));
  const memory=read(join(folder,'memory-'+n+'.ndjson'));
  const raw=read(join(run,'frametimes.us')),log=read(join(run,'play.log.err'));
  assert.equal(sha(raw),m.framesSHA256);
  assert.equal(sha(memory),m.memorySHA256);
  assert.equal(sha(log),m.logSHA256);
  const rows=memory.toString().trimEnd().split(/\r?\n/).map(s=>JSON.parse(s));
  const exit=JSON.parse(read(join(run,'exit.json')));
  assert.deepEqual(gpuUsage(rows,m.window,log.toString().split(' ',1)[0],exit.at,mode),m.gpu);
  assert(m.gpu.continuous&&Number.isFinite(m.gpu.meanPct));
  const times=raw.toString().split(/\r?\n/).slice(r.first-2,r.last-1).map(Number);
  assert.equal(sha(times.join('\n')+'\n'),r.traceHash);
  const slow=times.map((v,i)=>i).sort((a,b)=>times[b]-times[a]).slice(0,r.local.low1Count);
  const {beforeCoverage:pre,coveringMinute:cover}=m.rt;
  assert(pre.through+1===cover.first&&cover.first<=r.first&&cover.through>=r.last);
  assert([pre.rejected,cover.rejected].every(Number.isSafeInteger));
  return {...r,n,name,color,native,times,slow,save:req.fullDigest,gpu:m.gpu,pre,cover};
}

function card({n,color,name,native,local:l,labDisplay:d,gpu}){
  const {targetFps:avg,minLow1Fps:low}=l;
  const stat=(v,goal,ok)=>`<div><small>${goal===avg?'평균':'하위 1%'} · ${goal} FPS 목표</small>
    <strong>${v.toFixed(3)}</strong><em class="${ok?'pass':''}">${ok?'달성':'미달'}</em>
    <div class="track"><i style="width:${Math.min(100,v/goal*100)}%"></i></div></div>`;
  return `<article style="--c:${color}">
    <h2><i></i>${n}차 · ${name}</h2>
    <p>${native?'네이티브 4K · FSR 끔':'FSR Quality · 1440p → 4K'}</p>
    <div class="rates">${stat(l.fps,avg,l.averageMeetsTarget)}${stat(l.low1Fps,low,l.low1MeetsTarget)}</div>
    <p>PortWatch 모의 계산<br><b>평균 ${d.fps.toFixed(1)} · 하위 1% ${d.low1Fps.toFixed(1)} FPS</b></p>
    <p class="gpu">GPU 3D 평균 <b>${gpu.meanPct.toFixed(2)}%</b></p>
    <p class="gpu">최장 프레임 <b>${l.slowestMs.toFixed(3)} ms</b></p>
    </article>`;
}

// No browser dependencies. Keep slider positions in integer microseconds.
function chart(runs){
  const el=id=>document.getElementById(id),canvas=el('plot'),ctx=canvas.getContext('2d'),cursor=el('cursor');
  let from=0,to=60e6,pos=0,visible=runs;
  for(const r of runs){
    let t=0;
    r.starts=r.times.map(dt=>{const x=t;t+=dt;return x});
    r.btn=el('toggle'+r.n);
    r.btn.onclick=()=>{
      const active=r.btn.getAttribute('aria-pressed')==='true';
      if(active&&visible.length===1)return;
      r.btn.setAttribute('aria-pressed',String(!active));
      refresh();
    };
  }
  function refresh(){
    visible=runs.filter(r=>r.btn.getAttribute('aria-pressed')==='true');
    for(const r of runs){
      el('read'+r.n).hidden=!visible.includes(r);
      r.btn.setAttribute('aria-disabled',String(visible.length===1&&visible.includes(r)));
    }
    from=Number(el('range').value)*1e6;
    to=from+10e6;
    if(from<0){from=0;to=60e6}
    cursor.min=from;cursor.max=to-1;
    let worst=-1;
    for(const r of visible)for(const [i,t] of r.starts.entries()){
      if(t>=from&&t<to&&r.times[i]>worst){worst=r.times[i];pos=t}
    }
    draw();
  }
  function draw(){
    const w=canvas.clientWidth,h=canvas.clientHeight,s=window.devicePixelRatio||1;
    canvas.width=w*s;canvas.height=h*s;ctx.setTransform(s,0,0,s,0,0);
    const guides=[...new Set(visible.map(r=>r.target))].flatMap(f=>f===60?[1000/60,20]:[1000/30,40]);
    const fit=el('fit').checked,tail=el('tail').checked;
    let lo=fit?Infinity:Math.min(...guides),hi=fit?0:Math.max(...guides);
    for(const r of visible)for(const [i,t] of r.starts.entries()){
      if(t<to&&t+r.times[i]>from){lo=Math.min(lo,r.times[i]/1000);hi=Math.max(hi,r.times[i]/1000)}
    }
    lo=Math.max(0,Math.floor(lo)-1);hi=Math.ceil(hi)+1;
    const x=t=>48+(w-66)*(t-from)/(to-from),y=ms=>h-30-(h-46)*(ms-lo)/(hi-lo);
    function line(a,b,c,d,color){
      ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.stroke();
    }
    ctx.font='12px system-ui';ctx.fillStyle='#495766';ctx.textAlign='center';
    const steps=w<450?2:to-from>10e6?6:5;
    for(let i=0;i<=steps;i++){
      const t=from+(to-from)*i/steps;
      line(x(t),16,x(t),h-30,'#e8edef');ctx.fillText(t/1e6+'초',x(t),h-8);
    }
    ctx.textAlign='right';ctx.fillText('ms',39,13);
    const step=Math.ceil((hi-lo)/6),labels=[];
    for(let ms=Math.ceil(lo/step)*step;ms<=hi;ms+=step){
      if(!fit&&guides.some(g=>Math.abs(y(ms)-y(g))<17))continue;
      line(48,y(ms),w-18,y(ms),'#e2e8ea');ctx.fillText(ms,39,y(ms)+4);
    }
    ctx.setLineDash([5,4]);
    if(!fit)for(const ms of guides){
      line(48,y(ms),w-18,y(ms),'#748696');
      if(labels.every(v=>Math.abs(v-y(ms))>15)){
        ctx.fillText(Number(ms.toFixed(2)),39,y(ms)+4);labels.push(y(ms));
      }
    }
    ctx.setLineDash([]);ctx.save();ctx.beginPath();ctx.rect(48,0,w-66,h-24);ctx.clip();
    for(const r of visible){
      ctx.strokeStyle=r.color;ctx.lineWidth=1.25;ctx.globalAlpha=tail ? .48 : .85;ctx.beginPath();
      for(const [i,t] of r.starts.entries())if(t<to&&t+r.times[i]>from){
        ctx.lineTo(x(t),y(r.times[i]/1000));ctx.lineTo(x(t+r.times[i]),y(r.times[i]/1000));
      }
      ctx.stroke();ctx.globalAlpha=1;ctx.fillStyle=r.color;
      if(tail)for(const i of r.slow){
        ctx.beginPath();ctx.arc(x(r.starts[i]),y(r.times[i]/1000),3.25,0,Math.PI*2);ctx.fill();
      }
    }
    ctx.restore();line(x(pos),12,x(pos),h-30,'#182c41');
    const time=(pos/1e6).toFixed(3)+'초';
    cursor.value=pos;el('time').textContent=time;
    const output=visible.map(r=>{
      const i=r.starts.findLastIndex(t=>t<=pos),ms=r.times[i]/1000;
      const text=r.n+'차 · '+(r.first+i)+'번 · '+ms.toFixed(3)+' ms'+(r.slow.includes(i)?' · 하위 1%':'');
      el('read'+r.n).textContent=text;
      ctx.beginPath();ctx.arc(x(pos),y(ms),4.5,0,Math.PI*2);ctx.fillStyle=r.color;ctx.fill();
      ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke();return text;
    });
    cursor.setAttribute('aria-valuetext',[time,...output].join(', '));
  }
  function seek(t){pos=Math.max(from,Math.min(to-1,Math.round(t)));draw()}
  canvas.onpointerdown=canvas.onpointermove=e=>seek(from+(to-from)*(e.clientX-canvas.getBoundingClientRect().left-48)/(canvas.clientWidth-66));
  cursor.oninput=()=>seek(+cursor.value);
  cursor.onkeydown=e=>{
    if(!/^Arrow(Left|Right|Up|Down)$/.test(e.key))return;
    e.preventDefault();seek(pos+(/Left|Down/.test(e.key)?-1:1)*(e.shiftKey?1e6:10000));
  };
  el('range').onchange=refresh;el('fit').onchange=draw;el('tail').onchange=draw;
  window.addEventListener('resize',draw);refresh();
}

const css=`
*{box-sizing:border-box}body{background:#f2f5f7;color:#142d43;font:15px/1.55 system-ui,"Malgun Gothic",sans-serif;word-break:keep-all;font-variant-numeric:tabular-nums;margin:0}
main{max-width:1190px;margin:auto;padding:28px 24px}header,.tools,.read,.options{display:flex;align-items:center;gap:8px 18px;flex-wrap:wrap}
header{justify-content:space-between;font:700 12px ui-monospace,monospace;letter-spacing:.08em;padding-bottom:12px;border-bottom:1px solid #c6d2dc}
h1{font-size:clamp(28px,4vw,44px);letter-spacing:-.06em;margin:22px 0 3px;line-height:1.25}h2,h3,p{margin:0}h2{font-size:21px;letter-spacing:-.04em}
p,small,footer,.options{font-size:13px;color:#526579}p b{color:#253d52;font-weight:650}
article,.graph,details{background:white;border:1px solid #d5dfe6;border-radius:14px;padding:17px 20px;margin-top:12px}
.summary,.rates{display:grid;grid-template-columns:1fr 1fr;gap:16px}.summary,.graph{margin:22px 0}.rates{margin:10px 0 14px}
section{min-width:0}.rates small{display:block}strong{display:block;font-size:clamp(22px,2.5vw,30px);letter-spacing:-.04em;color:var(--c)}
em{display:block;font-style:normal;font-size:12px;color:#99420e}.pass{color:#066849}
i{display:block;background:var(--c);height:100%;border-radius:8px}.track{height:5px;border-radius:8px;background:#e6ecef;margin-top:3px}
h2 i,button i{display:inline-block;width:10px;height:10px;margin-right:8px}article p+p{margin-top:4px}
.tools{gap:8px;margin:15px 0 10px}.options{margin-bottom:9px}button,select{background:white;border-radius:8px;border:1px solid #b7c8d3;font:inherit;color:inherit;padding:6px 12px}
button,select,label,summary{cursor:pointer}button{font-size:14px;font-weight:650}button[aria-pressed=true]{background:var(--c);border-color:var(--c);color:white}
button[aria-pressed=true] i{background:white}button[aria-pressed=false]{text-decoration:line-through;color:#455766}
:focus-visible{outline:3px solid #007ab7;outline-offset:3px}input{accent-color:#173e5b}
canvas{width:100%;height:275px;display:block;touch-action:pan-y;cursor:crosshair}.read{background:#f3f6f8;border-radius:8px;padding:10px 12px;font-size:13px;font-weight:650}
.read span{color:var(--c)}#cursor{width:100%;margin:10px 0}footer p{margin:7px 0}summary{font-weight:700;color:#254664}
code{overflow-wrap:anywhere}details p{border-top:1px solid #e3eaef;padding-top:8px}details b{color:var(--c)}
aside{margin:16px 0 -6px;padding:10px 14px;background:#fff6df;color:#6a400b;border-left:4px solid #bd710c;border-radius:4px;font-size:14px;line-height:1.6;break-inside:avoid}
aside b{display:inline-block;margin-right:12px}
@media(max-width:810px){main{padding:16px 12px}article,.graph,details{padding:14px}.tools{gap:6px}button{padding:7px 9px}}
.summary{grid-template-columns:repeat(var(--count),minmax(0,1fr));gap:12px}
.summary article{margin:0;padding:16px;border-top:3px solid var(--c)}
article h2{font-size:15px;margin-bottom:4px}.rates{gap:10px}.gpu{display:flex;justify-content:space-between}
.rates+p{border-block:1px solid #e3eaef;padding:10px 0;margin-bottom:9px}
@media(max-width:1130px){.summary.four{grid-template-columns:1fr 1fr}}
@media(max-width:765px){.summary{grid-template-columns:1fr}aside b{display:block}}
@media(max-width:610px){.summary,.summary.four{grid-template-columns:1fr}canvas{height:240px}}
@media print{main{padding:0}.tools,.options,#cursor,.help{display:none}.graph,article,section{break-inside:avoid}body{background:white}}`;

function report(runs){
  const data=runs.map(({n,color,times,first,slow,local})=>({n,color,times,first,slow,target:local.targetFps}));
  const rejected=runs.reduce((sum,r)=>sum+r.cover.rejected,0);
  const ids=runs.map(r=>r.n+'차').join(' · ');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>짬뽕 4K · ${ids} 프레임 비교</title><style>${css}</style></head><body>
<main><header><span>JJAMPPONG / 4K</span><span>로컬 측정 · PortWatch 비공식</span></header>
<h1>4K 렌더링 성능 비교</h1>
<p>출력 3840 × 2160　·　동일 세이브에서 각각 60초 측정　·　하드웨어 RT 켬　·　게임 내 프레임 생성 끔</p>
${runs.some(r=>r.n==='20')?'':'<aside aria-label="측정 제외 사유"><b>20차 · FPS 집계 제외</b>업로드 버퍼 중복 보관을 줄인 빌드에서 측정 시작 전에 GPU 대기 시간이 30초를 넘어 시험이 중단됐습니다. 원인은 확인되지 않았습니다.</aside>'}
<div class="summary ${runs.length===4?'four':''}" style="--count:${runs.length}">${runs.map(card).join('')}</div>
<section class="graph"><h2>프레임 시간</h2>
<p>낮을수록 빠릅니다. 점선은 평균과 하위 1% 목표에 해당하는 시간입니다. FSR은 16.67 · 20 ms, 네이티브는 33.33 · 40 ms입니다.</p>
<div class="tools" role="group" aria-label="그래프에 표시할 시험 선택">
${runs.map(r=>`<button id="toggle${r.n}" style="--c:${r.color}" aria-pressed="true"><i></i>${r.n}차 ${r.native?'네이티브':'FSR'}</button>`).join('')}</div>
<div class="options"><label>시간 구간 <select id="range"><option value="-1">전체 60초</option>
${Array.from({length:6},(_,i)=>`<option value="${i*10}">${i*10}–${i*10+10}초</option>`).join('')}</select></label>
<label><input id="tail" type="checkbox" checked> 하위 1% 강조</label>
<label><input id="fit" type="checkbox"> 목표선 숨기고 세로축 확대</label></div>
<canvas id="plot" role="img" aria-label="시험별 경과 시간에 따른 프레임 시간. 하단 슬라이더에서 각 시점의 수치 확인 가능"></canvas>
<div class="read"><b id="time"></b>${runs.map(r=>`<span id="read${r.n}" style="--c:${r.color}"></span>`).join('')}</div>
<input id="cursor" type="range" step="1" aria-label="경과 시간 선택" aria-describedby="help">
<p class="help" id="help">시험이나 구간을 고르면 해당 범위에서 가장 긴 프레임으로 이동합니다. 그래프를 짚거나 슬라이더에서 방향키로 0.01초, Shift와 방향키로 1초씩 이동하세요. 위 수치는 전체 60초 기준입니다.</p>
</section>
<footer><p><b>해석 범위</b>　각 실행의 측정 시작 시점을 맞췄습니다. 같은 초에도 장면과 부하가 다를 수 있습니다. 주행 성능, 장기 안정성, PS5 Pro 대비 화질은 이 측정으로 확인할 수 없습니다.</p>
<p><b>로컬 기준</b>　하위 1%는 프레임 수의 1%를 올림해 가장 느린 프레임을 고른 뒤 그 수를 소요 시간 합계(초)로 나눕니다. 목표 판정에는 반올림 전 값을 사용했습니다. 50 · 25 FPS는 자체 잠정 기준입니다.</p>
<p><b>PortWatch 모의 계산</b>　같은 간격을 0.01 ms로 반올림하고 하위 1% 개수를 내린 뒤 FPS를 소수 첫째 자리까지 표시했습니다. 공식 로그나 점수를 생성하지 않았습니다. 네이티브 4K는 업스케일링 시험 조건 밖이며 외부 프레임 생성 여부는 이 기록만으로 확인되지 않습니다.</p>
<p><b>GPU 3D</b>　Windows에서 측정한 해당 프로세스 3D 엔진 사용률의 시간 가중 평균입니다. 사용률만으로 지연 원인을 확정할 수 없습니다.</p>
<details><summary>프레임 범위 · 하위 1% 표본 · RT 참조 거절 · 구간 SHA-256</summary>
<p>누적 시간이 60초에 도달하는 마지막 프레임까지 포함했습니다. RT 카운터는 측정과 겹치는 집계 구간 전체에서 총 ${rejected}건을 거절했습니다. 앞선 집계치는 따로 표시합니다.</p>
${runs.map(r=>`<p style="--c:${r.color}"><b>${r.n}차</b>　${r.first}–${r.last}번 · ${r.frames}프레임 · ${(r.local.totalUs/1e6).toFixed(3)}초 · GPU 3D ${r.gpu.overlapRows}개 표본<br>
하위 1%는 로컬 ${r.local.low1Count}개 (${(r.local.low1Us/1000).toFixed(3)} ms), 모의 계산 ${r.labDisplay.low1Count}개 · RT 참조 거절은 측정 전 ${r.pre.rejected}건, 측정 포함 ${r.cover.rejected}건<br><code>${r.traceHash}</code></p>`).join('')}
</details></footer></main><script>(${chart.toString()})(${JSON.stringify(data)})</script></body></html>\n`;
}
if(import.meta.main){
  const ids=process.argv.length===2?['17','18','19']:process.argv.slice(2);
  assert(['17 18 19','17 18 19 20'].includes(ids.join(' ')),'usage: node lmb-trials-view.mjs [17 18 19 [20]]');
  const runs=ids.map(trial);
  assert(runs.every(r=>r.save===runs[0].save),'save game mismatch');
  process.stdout.write(report(runs));
}
