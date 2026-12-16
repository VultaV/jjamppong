import assert from 'node:assert/strict';
import {join,resolve,relative} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const folder=resolve(import.meta.dirname,'../reports/vram/lmb-qs');
const read=name=>JSON.parse(readFileSync(join(folder,name),'utf8'));
const a=read('pair-6-7.json'),b=read('pair-7-8.json');
assert.equal(a.saveDigest,b.saveDigest);
assert.deepEqual(a.quality.still,b.quality.still);
assert.deepEqual(a.quality.active,b.quality.active);
const defs=[
 ['네이티브 4K',a.native,6,30],
 ['FSR Quality',a.quality,7,60],
 ['FSR Quality · 게임 RT 옵션',b.titleFlags,8,60]
];
const cards=defs.map(([title,r,n,goal])=>{
 const cmd=read('../lmb-pilot/input-pad-'+n+'.json');
 const proof=read((n===6?'../lmb-idle/':'')+'replay-'+n+'.json');
 assert.equal(proof.run,r.run);
 assert.equal(cmd.sha256,r.exe);
 const step=proof.proof.at(-1);
 assert.equal(step.op,'tilt-down');
 const file=join(proof.run,'frames','frame-'+step.frames.at(-1)+'.png');
 const bytes=readFileSync(file);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),step.digests.at(-1));
 assert.equal(bytes.readUInt32BE(16),3840);assert.equal(bytes.readUInt32BE(20),2160);
 const path=relative(folder,file).replaceAll('\\','/');
 assert(/^[a-zA-Z0-9/.-]+$/.test(path));
 return {title,path,goal,still:r.still,active:r.active};
});
const html=`<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Jjamppong · 4K 렌더링 비교</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101719;color:#edf3f3;font:16px/1.65 "Malgun Gothic",sans-serif}
main{max-width:1230px;padding:32px 4%;margin:auto}small,footer,p{color:#b6cacb}h1{font-size:clamp(23px,4vw,39px);letter-spacing:-.055em;line-height:1.18;margin:10px 0}
h2{margin:28px 0 10px;font-size:19px}a{color:#7adcc8}select,button{margin:3px;font:inherit;border:1px solid #5c797c;border-radius:6px;padding:5px 9px;background:#16282a;color:#eff}
#scene{position:relative;aspect-ratio:16/9;overflow:hidden;background:#070b0f;margin-top:14px;border-radius:8px}
#scene img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
#bar{position:absolute;top:0;bottom:0;width:2px;background:#fdf6de;left:50%;pointer-events:none;box-shadow:0 0 4px black}
#scene input{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:ew-resize}#scene:focus-within{outline:2px solid #80ffe6}
.controls{display:flex;justify-content:space-between;flex-wrap:wrap;align-items:center;gap:4px}table{border-collapse:collapse;min-width:655px;width:100%;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
td,th{padding:10px;border-bottom:1px solid #284044}thead{font-size:14px;color:#b6cacb}th{text-align:left}td:nth-child(2){color:#72edcf;font-weight:bold}p{margin:6px 0}label{font-size:14px}footer{font-size:14px;margin-top:25px}
</style><main>
<small>JJAMPPONG　 /　 RX 9070 XT　 /　 2026.12.16</small>
<h1>차량 옆 야간 장면 · 4K 렌더링 비교</h1>
<p>같은 v457 저장본 · 하드웨어 RT 켬 · FG 끔 · 물체 거리 115% · AF 16× · 심도 끔</p>
<h2>자동 조작 후 마지막 원본 프레임</h2>
<div class="controls"><label>왼쪽 <select id="a"></select></label><button id="swap">좌우 바꾸기</button><label>오른쪽 <select id="b"></select></label></div>
<div id="scene"><img id="right" alt="오른쪽 시험 화면"><img id="left" alt="왼쪽 시험 화면"><div id="bar"></div><input type="range" id="slider" value="50" aria-label="두 화면의 경계 이동"></div>
<div class="controls"><a id="la">왼쪽 4K 원본</a><small>그림을 좌우로 밀어 비교하세요.</small><a id="lb">오른쪽 4K 원본</a></div>
<p>실행별로 카메라 각도와 게임 시각에 작은 차이가 있습니다. 화면 경계의 위치 차이는 화질 판정에서 제외하세요.</p>
<h2>회전이 끝난 뒤 2초 후부터 30초간</h2>
<div style="overflow:auto"><table><thead><tr><th>조건</th><td>평균 FPS</td><td>평균 ms</td><td>P99 ms</td><td>목표 FPS</td><td>조작 중 FPS</td></tr></thead><tbody id="rows"></tbody></table></div>
<footer>각 조건을 한 번씩 측정했습니다. P99는 프레임 시간의 99번째 백분위수입니다. 게임 RT 옵션은 상위 가속 구조 최적화 설정을 게임에 맡긴 별도 시험입니다. 네이티브와 FSR은 실행 파일이 다릅니다. 이 장면으로 주행 성능이나 PS5 Pro 대비 화질을 평가할 수 없습니다.
<p><a href="pair-6-7.json">네이티브와 FSR 기록</a>　<a href="pair-7-8.json">RT 옵션 비교 기록</a></p></footer>
</main><script>
const cards=`+JSON.stringify(cards)+`;
const get=id=>document.getElementById(id);
const x=get('a'),y=get('b'),s=get('slider');
cards.forEach((c,i)=>{
 x.add(new Option(c.title,i));y.add(new Option(c.title,i));
 const row=get('rows').insertRow();
 const h=document.createElement('th');h.scope='row';h.textContent=c.title;row.append(h);
 [c.still.fps,c.still.meanMs,c.still.p99ms,c.goal,c.active.fps].forEach(n=>row.insertCell().textContent=n.toFixed(2));
});
y.value='1';
function load(){get('la').href=get('left').src=cards[x.value].path;get('lb').href=get('right').src=cards[y.value].path}
function cut(){get('left').style.clipPath='inset(0 '+(100-s.value)+'% 0 0)';get('bar').style.left=s.value+'%'}
get('swap').onclick=()=>{const v=x.value;x.value=y.value;y.value=v;load()};
x.onchange=y.onchange=load;s.oninput=cut;load();cut();
</script></html>`;
writeFileSync(join(folder,'compare.html'),html,{flag:'wx'});
