import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {stats} from './pilot-pair.mjs';
import {location} from './pilot-review.mjs';
import {bins,summary,chart,style} from './lmb-43-frames.mjs';
import {audit} from './lmb-unprofiled47-review.mjs';
import {compareSet} from './bogdy-drift.mjs';
const dir=join(base,'reports/vram'),lab=join(dir,'lmb-unprofiled47');
export const file=join(lab,'frames-46-47.html');

export function samples(r,metrics,raw){
 const w=r.window;
 assert.equal(sha(raw),metrics.framesSHA256);
 const times=raw.toString().trimEnd().split(/\r?\n/).slice(w.first-2,w.last-1).map(Number);
 assert.equal(sha(times.join('\n')+'\n'),w.traceHash);
 for(const [k,v] of Object.entries(stats(times,60)))assert.equal(w[k],v,k);
 const slow=times.map((us,i)=>({us,i})).sort((a,b)=>b.us-a.us).slice(0,w.low1Count).map(a=>a.i);
 assert.equal(slow.length,Math.ceil(times.length/100));
 assert.equal(slow.reduce((s,i)=>s+times[i],0),w.low1Us);
 return {w,times,slow,parts:bins(times)};
}
export async function dataset(){
 const results=await audit();
 const runs=[46,47].map(n=>{
   const from=k=>JSON.parse(read(join(n===46?join(dir,'lmb-refit46'):lab,k+'-'+n+'.json')));
   const r=from('review'),m=from('metrics'),o=from('outcome');
   if(n===47)assert.deepEqual({review:r,metrics:m,outcome:o,scene:from('scene')},results);
   const {run,req}=location('lmb-pad-'+n);
   assert(r.exe===req.sha256&&req.sha256===results.review.exe&&r.save===results.review.save);
   assert.equal(req.cardTimes,n===46);assert.equal(o.gpu3dPct,m.gpu.meanPct);
   assert.deepEqual(o.window,r.window);
   return {n,label:n===46?'상세 계측 켬':'상세 계측 끔',gpu:o.gpu3dPct,
     ...samples(r,m,read(join(run,'frametimes.us')))};
 });
 const drift=await compareSet(['46','47']);
 assert.deepEqual(drift,JSON.parse(read(join(dir,'bogdy/drift-46-47.json'))));
 return {runs,drift};
}
export function html({runs,drift}){
 const [a,b]=runs;
 const fmt=x=>x.toFixed(3);
 const pair=drift.between[0];
 const payload=runs.map(({n,times,slow,w})=>({n,times,slow,first:w.first}));
 const section=(title,q)=>'<tr><th scope="row">'+title+'</th><td>'+q.summary.matched+' / 12</td><td>'+q.summary.displaced+'</td><td>'+fmt(q.summary.meanAbsExposure)+'</td><td>'+(q.status==='rejected'?'보류':'후보')+'</td></tr>';
 return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>상세 GPU 계측과 프레임 시간 · Jjamppong</title><style>${style}
.series46{--color:#046a65}.series47{--color:#a34508}.series46,.series47{color:var(--color)}
article h2{color:#162c2f}.section{margin:14px 0}.section p{margin:6px 0}.section td,.section th{padding:9px 12px}
aside{margin:0 0 18px;padding:12px 16px;border-left:4px solid #ae5116;background:#fff1de;color:#673212}
tbody tr:hover{background:#f2f5f3}a{color:#055e59}
</style></head><body><main>
<div class="mast"><span>JJAMPPONG &nbsp; / &nbsp; LMB</span><span>RX 9070 XT &nbsp; · &nbsp; 4K</span></div>
<header><div><h1>상세 GPU 계측과 프레임 시간</h1><p>정차 후 카메라 이동 · 60초 · 동일 빌드와 설정 · 각 1회</p></div>
<p>2560×1440 → 3840×2160<br>FSR Quality · 하드웨어 RT 켬 · 게임 내 FG 끔</p></header>
<aside>두 시험의 구도와 환경이 같다는 근거가 부족합니다. 아래 차이에는 장면 차이도 포함될 수 있습니다. 하위 1% 기준은 50 FPS로 잠정 설정했습니다.</aside>
<section class="grid" aria-label="성능 목표와 측정 결과">${runs.map((r,i)=>summary(r,runs[i-1])).join('')}</section>
<section class="chart"><h2>프레임 간격</h2><p>점선은 60 FPS의 16.67ms와 50 FPS의 20ms입니다. 값이 낮을수록 빠릅니다.</p>
<div class="tools"><nav id="ranges" aria-label="시간 범위"><button value="all">전체</button>
${Array.from({length:6},(_,i)=>'<button value="'+10*i+'">'+10*i+'–'+10*(i+1)+'초</button>').join('')}</nav>
<label><input id="tails" type="checkbox" checked>하위 1% 강조</label><label><input id="fit" type="checkbox">세로축 확대</label></div>
<canvas id="graph" aria-label="프레임별 시간 그래프"></canvas>
<div class="cursor"><b id="stamp"></b>${runs.map(r=>'<span class="series'+r.n+'" id="read'+r.n+'"></span>').join('')}</div>
<input id="cursor" type="range" min="0" max="60" step="0.001" aria-label="경과 시간 선택">
<p>구간을 고르면 47차에서 가장 오래 걸린 프레임을 표시합니다. 그래프를 짚거나 슬라이더를 움직이면 해당 시각의 프레임을 볼 수 있습니다.</p></section>
<article class="section"><h2>구간별 FPS</h2>
<div class="scroll"><table><thead><tr><th>시작 시각 기준</th><th class="series46">46차 평균</th><th>하위 1%</th><th class="series47">47차 평균</th><th>하위 1%</th></tr></thead>
<tbody>${a.parts.map((_,i)=>'<tr><th scope="row">'+10*i+'–'+(10*i+10)+'초</th>'+runs.map(r=>'<td class="series'+r.n+'">'+fmt(r.parts[i].fps)+'</td><td>'+fmt(r.parts[i].low1Fps)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>
<p>각 구간에서 가장 느린 1%의 프레임 수를 올림한 뒤 그 수를 해당 프레임의 총 소요 시간으로 나눴습니다. 60초 전체에서는 46차 ${a.w.low1Count}개와 47차 ${b.w.low1Count}개를 사용했습니다.</p>
<p>GPU 3D는 Windows가 기록한 프로세스 사용률입니다. 47차에서는 그래픽 큐와 개별 작업 시간을 측정하지 않았습니다.</p></article>
<article class="section"><h2>카메라가 같은 장면으로 돌아왔나</h2>
<div class="scroll"><table><thead><tr><th>원본 화면 비교</th><th>일치 구역</th><th>위치 이탈</th><th>밝기 차이</th><th>판정</th></tr></thead><tbody>
${section('46차 좌우 왕복 전후',drift.within[0].turn)}
${section('47차 좌우 왕복 전후',drift.within[1].turn)}
${section('두 실행의 첫 좌우 조작 직전',pair.beforePan)}
${section('두 실행의 60초 측정 직전',pair.beforeMinute)}
</tbody></table></div><p>4K 화면의 고정된 12곳을 사용했습니다. 밝기 차이는 각 구역 평균 밝기 변화의 절댓값을 평균한 수치입니다. 구도가 비슷해도 실제 카메라 경로와 시각, 날씨는 확인할 수 없습니다.</p>
<p><a href="../bogdy/drift-46-47.json">구역별 비교 자료</a> · <a href="../lmb-refit46/review-46.json">46차 기록</a> · <a href="review-47.json">47차 기록</a></p></article>
</main><script>(${chart.toString()})(${JSON.stringify(payload)});</script></body></html>\n`;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const content=html(await dataset());
 if(op==='write')fresh(file,content);
 assert.equal(sha(read(file)),sha(content));
 console.log(file,sha(content));
}

