import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';

const data = new URL('../reports/vram/lmb-qs/lows-6-11.json', import.meta.url);
const labels = ['네이티브', 'FSR Quality', '게임 기본 RT 플래그', 'GPU 시간 측정', '이전 그리기 기록', '제출 분할 계획만 측정'];
const groups = [['기준 실행', [6,7]], ['설정 변경', [8,10]], ['진단 도구 사용', [9,11]]];
const windows = [
  ['mixed','혼합','60초','첫 카메라 이동부터 60초 동안의 전체 기록입니다.'],
  ['still','정지','30초','카메라를 멈춘 뒤의 기록입니다. 7차와 9차에는 각각 화면 저장 1회가 포함됩니다.'],
  ['active','카메라 조작','약 21초','카메라를 움직이며 화면을 저장했습니다. 움직임만으로 생긴 비용을 분리할 수 없습니다.'],
];
const fmt = x => x.toFixed(2);
const runName = n => `<span class="num">${n}차</span>${labels[n-6]}`;
const total = (rows,fn) => rows.reduce((a,r)=>a+fn(r),0);

export function view({schema,rows,lowFloor}) {
  assert.equal(schema,1);
  assert.deepEqual(lowFloor,{30:25,60:50});
  assert.deepEqual(rows.map(r=>r.variant),['native','quality','titleFlags','gpuTrace','priorDraws','planOnly']);
  rows.forEach((r,i)=>{
    assert.equal(r.n,i+6);
    assert.equal(r.cap,i ? 60 : 30);
    assert.equal(r.render,i?'2560x1440':'3840x2160');
    assert.equal(r.fgSamples,0);
    assert(!r.deviceFault && Number.isFinite(r.launch.worstMs) && Number.isInteger(r.launch.over100));
    for(const [key] of windows){
      const w=r[key];
      assert(w.first>=r.mixed.first && w.last<=r.mixed.last && w.frames===w.last-w.first+1);
      assert.equal(w.minLow1Fps,lowFloor[r.cap]);
      assert.equal(w.low1Count,Math.ceil(w.frames/100));
      assert(Math.abs(w.low1Count*1e6/w.low1Us-w.low1Fps)<1e-6);
      assert(w.fps<r.cap && w.low1Fps<w.minLow1Fps && w.over100===0);
      assert.equal(w.slowSaved,w.tail.filter(f=>w.savedFrames.includes(f.frame)).length);
    }
  });
  const a=total(rows,r=>r.active.slowSaved), b=total(rows,r=>r.active.low1Count);
  const s=total(rows,r=>r.still.slowSaved), t=total(rows,r=>r.still.low1Count);
  function chart(r,key) {
    const w=r[key], target=w.minLow1Fps;
    return `<tr>
      <th scope="row">${runName(r.n)}</th>
      <td class="bar"><div class="track" aria-hidden="true"><i style="width:${w.low1Fps/60*100}%"></i><b style="left:${target/60*100}%"></b></div></td>
      <td class="low">${fmt(w.low1Fps)}</td><td>${target}</td><td>${fmt(w.fps)}</td>
      <td>${fmt(w.p99ms)}</td><td>${fmt(w.maxMs)}</td>
      <td>${w.slowSaved} / ${w.low1Count}</td><td>${w.frames.toLocaleString('en-US')}</td></tr>`;
  }
  function panel([key,title,duration,note],i) {
    return `<section id="${key}"><h2><em>0${i+1}</em>${title} <small>${duration}</small></h2>
      <p>${note}</p><div class="scroll" role="region" tabindex="0" aria-label="${title} 측정값">
      <table><thead><tr><th scope="col">시험 조건</th><th class="bar" scope="col">하위 1% · 0–60 FPS</th>
      <th scope="col">하위 1%<br>FPS</th><th scope="col">잠정선<br>FPS</th><th scope="col">평균<br>FPS</th>
      <th scope="col">P99<br>ms</th><th scope="col">최장<br>ms</th><th scope="col">저장 일치<br>/ 표본</th><th scope="col">전체<br>프레임</th></tr></thead>
      ${groups.map(([group,ids])=>`<tbody><tr class="group"><th colspan="9" scope="rowgroup">${group}</th></tr>
      ${ids.map(n=>chart(rows[n-6],key)).join('')}</tbody>`).join('')}</table></div></section>`;
  }
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>짬뽕 · 4K RT 하위 1% 측정</title>
<style>
*{box-sizing:border-box}html{scroll-padding-top:1rem}body{margin:0;color:#162a34;background:#eef3f4;font:15px/1.55 "Segoe UI","Malgun Gothic",sans-serif;font-variant-numeric:tabular-nums;word-break:keep-all}
main{max-width:1140px;margin:auto;padding:32px 22px}header,section,aside{border-radius:17px;padding:25px 30px}
header{color:#fff;background:#122c3c}h1,h2,p{margin:0}h1{font-size:clamp(25px,4vw,38px);letter-spacing:-.055em;line-height:1.3;margin:10px 0}
.kicker,em{font-weight:700;letter-spacing:.09em;color:#76ddcc;font-style:normal;font-size:13px}
header .num{color:#8ad6ce}header p{color:#d7e6ed}.cards{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:22px 0 15px}
article{border-top:1px solid #476270;padding-top:11px}article strong{font-size:34px;color:#77e6d0;line-height:1.2;margin-right:5px}article div{margin:5px 0}
nav{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}a{display:inline-block;text-decoration:none;background:white;border:1px solid #d3dee2;border-radius:22px;padding:6px 15px;color:#143947;font-weight:600;font-size:14px}
a:hover,a:focus-visible{background:#174258;color:white}aside{border:1px solid #c4e5df;background:#e1f4ee;color:#144b44;padding:15px 23px}
section{margin-top:18px;background:white;box-shadow:0 2px 6px #223f5209;border:1px solid #dbe5e7}
h2{font-size:22px;letter-spacing:-.03em;display:flex;align-items:baseline;gap:11px}small,em{color:#086e68}small{font-size:16px}
section p,footer{color:#4c6271;margin:6px 0 12px}.scroll{overflow-x:auto}table{width:100%;min-width:795px;border-collapse:collapse;white-space:nowrap;font-size:14px}
th,td{padding:9px 8px;text-align:right;border-bottom:1px solid #e7edef}th:first-child{text-align:left;padding-left:3px}
thead th{font-size:12px;color:#526979;line-height:1.35}.group th{background:#f1f5f7;padding:4px 10px;font-size:12px;color:#415967}
tbody tr:not(.group):hover{background:#f0fbf9}.num{display:inline-block;width:39px;color:#5c7585;font-size:12px}
.bar{width:23%;text-align:left}.track{background:#e4ecee;border-radius:4px;position:relative;height:10px}
.track i{display:block;height:100%;background:#09877b;border-radius:4px}.track b{position:absolute;top:-4px;height:18px;width:2px;background:#b75212}
.low{color:#00766c;font-size:16px;font-weight:700}.starts{display:grid;grid-template-columns:repeat(6,1fr);gap:10px}.starts div{padding:11px;background:#fff5e9;border-radius:10px;color:#783a13;font-size:13px}
.starts strong{display:block;font-size:18px}footer{font-size:13px;padding:18px 5px}footer p+p{margin-top:7px}
@media(max-width:820px){main{padding:12px}header,section,aside{padding:16px}.cards{grid-template-columns:1fr}.starts{grid-template-columns:repeat(3,1fr)}.bar{display:none}table{min-width:650px}th,td{padding:8px 5px}.starts strong{font-size:15px}.starts div{padding:8px}}
@media print{main{padding:0}body{background:white}nav{display:none}section,header,aside{break-inside:avoid;padding:12px}.scroll{overflow:visible}table{min-width:0;font-size:11px}.bar{display:none}*{print-color-adjust:exact}th,td{padding:5px}}
</style></head><body><main>
<header><div class="kicker">JJAMPPONG　 /　 4K　·　RT 켬　·　FG 끔　 /　 06–11</div>
<h1>하위 1% 프레임 속도</h1><p>혼합 60초 기준으로 두 기본 설정 모두 평균 목표와 하위 1% 잠정선에 못 미쳤습니다.</p>
<div class="cards">${rows.slice(0,2).reverse().map(r=>`<article><b>${runName(r.n)}　·　${r.render.replace('x','×')} 렌더</b>
<div><strong>${fmt(r.mixed.low1Fps)}</strong> FPS　/　잠정선 ${lowFloor[r.cap]} FPS</div>
<p>평균 ${fmt(r.mixed.fps)} FPS　·　목표 ${r.cap} FPS</p></article>`).join('')}</div>
<p>카메라 조작 구간에서 가장 느린 1%에 속한 프레임 ${b}개 중 ${a}개가 화면 저장 시점과 겹쳤습니다. 정지 구간에서는 ${t}개 중 ${s}개가 겹쳤습니다.</p></header>
<nav aria-label="구간 이동">${windows.map(([k,v,d])=>`<a href="#${k}">${v} ${d}</a>`).join('')}<a href="#launch">시작 지연</a><a href="#notes">측정법</a></nav>
<aside>혼합 구간 안에 정지와 조작 구간이 들어 있습니다. 세 구간을 합산하지 마세요. 화면 저장 비용이 하위 1%에 섞였을 수 있어 캡처를 끈 반복 시험이 필요합니다. 모든 프레임을 포함했습니다.</aside>
${windows.map(panel).join('')}
<section id="launch"><h2><em>04</em>시작 지연</h2><p>혼합 측정 전의 최장 프레임 시간과 100 ms 초과 횟수입니다. 혼합 60초 안에서는 여섯 차례 모두 100 ms 초과가 없었습니다.</p>
<div class="starts">${rows.map(r=>`<div>${r.n}차<strong>${r.launch.worstMs.toFixed(1)} ms</strong>100 ms 초과 ${r.launch.over100}회</div>`).join('')}</div></section>
<section id="notes"><h2>측정값 읽는 법</h2>
<p><b>하위 1% FPS</b>는 프레임 시간이 긴 순서로 전체의 1%를 올림해 뽑고, 이 표본의 평균 시간(ms)으로 1,000을 나눈 값입니다. 초록 막대는 측정값, 주황 선은 잠정 기준입니다.</p>
<p><b>P99</b>는 전체 프레임 시간의 99번째 백분위입니다. 7차 혼합 구간은 P99가 ${fmt(rows[1].mixed.p99ms)} ms이고, 가장 느린 ${rows[1].mixed.low1Count}개 프레임의 평균은 ${fmt(rows[1].mixed.low1Us/1000/rows[1].mixed.low1Count)} ms입니다. 두 지표의 역수는 서로 다를 수 있습니다.</p>
<p><b>저장 일치</b>는 가장 느린 1% 중 화면을 저장한 프레임 수입니다. 진단 도구를 사용한 9·11차와 설정을 변경한 8·10차는 7차와 조건이 달라 작은 차이로 성능 순위를 정하기 어렵습니다.</p></section>
<footer><p>로컬 Present 간격 · 동일 세이브 · 3840×2160 출력 · 자료 lows-6-11.json</p><p>장시간 주행, PS5 Pro 화질 비교, PortWatch 점수는 이 측정에서 평가하지 않았습니다.</p></footer>
</main></body></html>\n`;
}
if(import.meta.main)writeFileSync(new URL('lows.html',data),view(JSON.parse(readFileSync(data,'utf8'))),{flag:'wx'});
