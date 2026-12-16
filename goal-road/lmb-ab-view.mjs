import assert from 'node:assert/strict';
import {join,relative} from 'node:path';
import {pair} from './lmb-ab.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {hash} from './launch.mjs';
const out=join(base,'reports/vram/lmb-focus');
const fmt=(n,d=2)=>Number.isFinite(n)?n.toFixed(d):'—';
const pct=v=>Number.isFinite(v)?fmt(v,1)+'%':'—';

function timeline(r){
 const {run}=location(r.id), raw=read(join(run,'frametimes.us')).toString().trim().split(/\r?\n/).map(Number);
 const w=r.window, v=raw.slice(w.first-2,w.last-1);
 assert.equal(v.length,w.frames);
 assert.equal(hash(Buffer.from(v.join('\n')+'\n')),w.traceHash);
 const bins=Array.from({length:60},()=>[]);
 let t=0;
 for(const us of v){bins[Math.min(59,Math.floor(t/1e6))].push(us); t+=us;}
 assert.equal(t,w.totalUs);
 return bins.map((a,i)=>({sec:i+1,n:a.length,max:a.length?Math.max(...a)/1e3:0,
   avg:a.length?a.reduce((s,x)=>s+x,0)/a.length/1e3:0}));
}

function render(p){
 const runs=[p.control,p.experiment],names=['기존 잠금','LMB 잠금'];
 const colors=['#086562','#a9401a'];
 const axis=runs.map(timeline);
 const ceiling=Math.max(40,10*Math.ceil(Math.max(...runs.map(r=>r.window.maxMs))/10));
 function graph(bins,j){
   let bars='';
   const y=ms=>170-ms*146/ceiling;
   for(const b of bins){
     const x=45+(b.sec-1)*11;
     bars+='<g><title>'+b.sec+'초 · '+b.n+'프레임 · 평균 '+fmt(b.avg)+' ms · 최대 '+fmt(b.max)+' ms</title><rect x="'+x+'" y="'+y(b.max)+'" width="9" height="'+(170-y(b.max))+'" fill="'+colors[j]+'" opacity=".34"/><rect x="'+x+'" y="'+y(b.avg)+'" width="9" height="'+(170-y(b.avg))+'" fill="'+colors[j]+'"/></g>';
   }
   const ticks=[0,ceiling/2,ceiling].map(ms=>'<text x="4" y="'+(y(ms)+4)+'">'+ms+'</text><path d="M43 '+y(ms)+'h661" stroke="#acb9bc" opacity=".46"/>').join('');
   const events=[20,35].map(t=>'<path d="M'+(45+11*t)+' 20v151" stroke="#293337" stroke-dasharray="4 3"/><text x="'+(49+11*t)+'" y="15">'+(t===20?'우회전':'좌회전')+'</text>').join('');
   return '<section><h3>'+names[j]+' <small>'+runs[j].id+'</small></h3><svg viewBox="0 0 720 199" role="img" aria-label="'+names[j]+' 프레임 시간 그래프">'+ticks+bars+events+'<path d="M43 '+y(1000/60)+'h661" stroke="#20262b" stroke-dasharray="2 2"/><text x="43" y="191">0초</text><text x="350" y="191">30초</text><text x="675" y="191">60초</text></svg></section>';
 }
 const measures=[
   ['평균 FPS',r=>r.window.fps,2],['하위 1% FPS',r=>r.window.low1Fps,2],
   ['프레임 시간 중앙값 (ms)',r=>r.window.p50ms,2],['P99 (ms)',r=>r.window.p99ms,2],
   ['최대 (ms)',r=>r.window.maxMs,2],['50 ms 초과 (프레임)',r=>r.window.over50,0],
   ['GPU 3D 평균 (%)',r=>r.metrics.gpu3dMean,1],['전용 메모리 중앙값 (GiB)',r=>r.metrics.medianDedicatedGiB,2],
   ['프레임 수',r=>r.window.frames,0],['하위 1% 표본 수',r=>r.window.low1Count,0]];
 const rows=measures.map(([name,get,d])=>{
   const [a,b]=runs.map(get);
   const valid=Number.isFinite(a)&&Number.isFinite(b);
   return '<tr><th>'+name+'</th><td>'+fmt(a,d)+'</td><td>'+fmt(b,d)+'</td><td>'+(valid?((b>a?'+':'')+fmt(b-a,d)):'—')+'</td></tr>';
 }).join('');
 const figs=runs.map((r,i)=>{
   const file=join(location(r.id).frames,'frame-'+r.snap.frame+'.png');
   const url=relative(out,file).replaceAll('\\','/');
   assert(/^[\w./-]+$/.test(url)&&hash(read(file))===r.snap.digest);
   return '<figure><a href="'+url+'"><img src="'+url+'" alt="'+names[i]+' 측정 직전 4K 화면"></a><figcaption>'+names[i]+' · '+r.snap.frame+' 프레임</figcaption></figure>';
 }).join('');
 const pass=runs.some(r=>r.window.bothRatesMet);
 return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>짬뽕 · 디스크립터 잠금 비교</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f5f5f1;color:#142d35;font:16px/1.65 "Malgun Gothic",sans-serif;font-variant-numeric:tabular-nums}main{margin:auto;max-width:1080px;padding:40px 4%}header{padding-bottom:16px;border-bottom:3px solid #194148}h1{font-size:clamp(27px,4vw,44px);margin:10px 0;letter-spacing:-.04em}h2{font-size:22px;margin:32px 0 8px}h3,figure{margin:8px 0}small,figcaption{font-size:14px;color:#506366}a{color:#086562}b{color:#086562}.big{font-size:21px}table{border-collapse:collapse;width:100%;font-size:clamp(12px,2vw,16px)}th,td{text-align:right;border-bottom:1px solid #ccd9d6;padding:9px 5px}th:first-child{text-align:left}tbody tr:nth-child(-n+2){background:#e1eee8;font-weight:bold}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}img,svg{width:100%;display:block}svg{font:15px sans-serif;fill:#243538;background:#fff;padding:9px}section{min-width:0}footer{margin-top:25px;border-top:1px solid #a8b9b8;padding-top:12px}p{margin:10px 0}@media(max-width:750px){.grid{grid-template-columns:1fr}main{padding-top:22px}th:first-child{width:40%}}</style>
<main><header><b>JJAMPPONG　 /　 RX 9070 XT　 /　 2026.12.16</b><h1>텍스처 잠금 방식과 하위 1% 프레임</h1>
<div>3840×2160 출력 · FSR Quality 2560×1440 · 하드웨어 RT 켬 · FG 끔</div></header>
<p class="big">하위 1%는 기존 <b>${fmt(runs[0].window.low1Fps)}</b> FPS, LMB <b>${fmt(runs[1].window.low1Fps)}</b> FPS였습니다.</p>
<p>로컬 목표는 평균 60 FPS와 하위 1% 50 FPS입니다. ${pass?'목표를 충족한 표본이 있습니다.':'두 조건 모두 목표에 미달했습니다.'} 동일 빌드에서 잠금 선택만 달리한 각 1회 결과이므로 차이가 반복될지는 알 수 없습니다.</p>
<table><thead><tr><th>측정 항목</th><th>기존</th><th>LMB</th><th>LMB − 기존</th></tr></thead><tbody>${rows}</tbody></table>
<p><small>하위 1%는 프레임 시간이 가장 긴 1%를 올림해 고른 뒤 그 평균 시간의 역수로 계산했습니다. P99는 개별 프레임 시간의 99백분위입니다.</small></p>
<h2>60초 동안 프레임 시간 (ms)</h2><p>막대 하나가 1초입니다. 진한 부분은 평균, 옅은 부분은 최대, 가로 점선은 60 FPS 기준인 16.67 ms입니다. 막대 위에 마우스를 올리면 수치가 보입니다.</p><div class="grid">${axis.map(graph).join('')}</div>
<h2>측정 직전의 시점</h2><div class="grid">${figs}</div><p>사진을 누르면 원본을 볼 수 있습니다. 두 화면의 배경 특징점 중앙 이동은 가로 ${fmt(p.alignment.x.medianX4kPx,0)} px, 세로 ${fmt(p.alignment.y.medianY4kPx,0)} px입니다. 월드 좌표가 같다는 보증은 없습니다.</p>
<h2>판정 범위</h2><p>같은 세이브 v457과 캐시를 복제했습니다. 20초와 35초에 카메라를 짧게 돌렸습니다. 측정 중 캡처가 발생하거나 입력이 중단되면 시험 전체를 제외했습니다. 14차는 준비 중 캡처 때문에 제외했습니다. 도심 주행, 수면과 야간의 오류 재현, PS5 Pro 대조 및 PortWatch 채점은 이 시험 범위 밖입니다.</p>
<footer><a href="pair.json">검증 원자료</a> · <a href="../lmb-compare/ANALYSIS.md">소스 분석</a> · <a href="../lmb-qs/lows.html">이전 6회 측정</a></footer></main></html>\n`;
}
if(import.meta.main){
 const [mode,a,b,...rest]=process.argv.slice(2);
 assert(['write','verify'].includes(mode)&&!rest.length&&[a,b].every(n=>/^[1-9]\d?$/.test(n)));
 const p=await pair(a,b);
 const files={'pair.json':JSON.stringify(p,null,2)+'\n','index.html':render(p)};
 for(const [f,s] of Object.entries(files)){
   if(mode==='write')fresh(join(out,f),s);
   assert.equal(read(join(out,f)).toString(),s);
 }
 console.log(JSON.stringify({diff:p.diff,alignment:p.alignment,metrics:[p.control.metrics,p.experiment.metrics]}));
}
