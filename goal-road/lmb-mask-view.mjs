import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {history} from './lmb-mask-history.mjs';
const dir=join(base,'reports/vram/lmb-mask');
const label={21:'기존 방식',22:'기존 방식',23:'기존 방식',25:'간접광',26:'그림자 후처리',28:'묶음 복사',29:'기준',31:'수면 분류',33:'그림자 연산',35:'그림자 주소',36:'복사 계측',37:'마스크 수정'};
const position=x=>((x-170)/100*100).toFixed(3)+'%';
export function page(){
 const data=history();
 assert.deepEqual(data,JSON.parse(read(join(dir,'history.json'))));
 const rows=data.rows.map(({n,minUs,maxUs,us,fps,low,compute,frames})=>{
   assert(minUs>170&&maxUs<270&&maxUs>=us&&us>=minUs);
   const title=n+'차 · '+minUs.toFixed(1)+'~'+maxUs.toFixed(1)+'µs · 컴퓨트 '+compute.toFixed(3)+'ms · '+frames+'프레임';
   const f='../'+(n===36?'lmb-c56obs':'lmb-profile')+'/review-'+n+'.json';
   return '<tr id="run'+n+'" title="'+title+'"><th scope="row"><a href="'+f+'">'+n+'차</a> '+label[n]+'</th>'+
   '<td><div class="plot"><span class="range" style="left:'+position(minUs)+';right:'+position(440-maxUs)+'"></span>'+
   '<i style="left:'+position(us)+'"></i></div></td><td>'+minUs.toFixed(1)+' – '+maxUs.toFixed(1)+'</td><td><b>'+us.toFixed(1)+'</b></td>'+
   '<td>'+fps.toFixed(2)+'</td><td>'+low.toFixed(2)+'</td></tr>';
 }).join('\n');
 const mean=data.rows.at(-1),control=data.rows.find(r=>r.n===29);
 const diff=((1-mean.us/control.us)*100).toFixed(1);
 return '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<title>그림자 마스크 GPU 시간 · 짬뽕탕</title><style>'+
 '*{box-sizing:border-box}body{margin:auto;padding:clamp(12px,4vw,50px);max-width:1210px;background:#f5f6f3;color:#152c36;font:16px/1.6 system-ui,sans-serif;word-break:keep-all}'+
 'h1{font-size:clamp(22px,3.4vw,36px);line-height:1.35;letter-spacing:-.04em;margin:.32em 0}header{color:#166865;font-weight:700;font-size:14px}p{max-width:84ch}a{color:#155c73;text-underline-offset:3px}'+
 'section{overflow:auto;background:white;border:1px solid #d7e0de;border-radius:12px}table{width:100%;min-width:820px;font-size:14px;font-variant-numeric:tabular-nums;border-collapse:collapse;text-align:right;white-space:nowrap}th,td{padding:8px 12px;border-bottom:1px solid #e7ebea}th:first-child{text-align:left}thead{background:#edf2ef;font-size:13px}th:nth-child(2){width:37%;text-align:center}.axis{display:flex;justify-content:space-between;font-size:11px;color:#526668}'+
 '.plot{height:24px;position:relative;background:repeating-linear-gradient(90deg,#d7e1df 0 1px,transparent 1px 20%);border-right:1px solid #d7e1df}.range,i{position:absolute;top:50%;background:currentColor;border-radius:10px}.range{height:4px;opacity:.55;transform:translateY(-50%)}i{width:11px;height:11px;transform:translate(-50%,-50%)}'+
 'tr{--ink:#47657b}.plot,b{color:var(--ink)}#run29{--ink:#9c4a19;background:#fff5e9}#run37{--ink:#047364;background:#ddf4ea}tbody tr:is(:hover,:focus-within){outline:2px solid #087867;outline-offset:-2px}label{display:block;margin:1em 0;font-weight:600;font-size:14px}body:has(input:checked) tbody tr:not(#run29,#run37){display:none}footer{font-size:14px;color:#465c62;margin-top:16px}</style>'+
 '<header>RX 9070 XT · 4K 출력 · FSR Quality · 하드웨어 RT 켬 · FG 끔</header>'+
 '<h1>그림자 마스크 처리 시간이 '+diff+'% 줄었습니다</h1>'+
 '<p>29차와 비교해 37차의 마스크 처리 시간은 프레임당 '+(control.us-mean.us).toFixed(2)+'µs 줄었습니다. 전체 평균과 하위 1%는 기존 11회 측정 범위 안에 있습니다.</p>'+
 '<label><input type="checkbox"> 29차 기준과 37차 수정본만 보기</label><section aria-label="회차별 GPU 계측 기록" tabindex="0">'+
 '<table><thead><tr><th>실행 기록</th><th>마스크 GPU 시간 (µs)<div class="axis"><span>170</span><span>190</span><span>210</span><span>230</span><span>250</span><span>270</span></div></th>'+
 '<th>구간 범위 (µs)</th><th>평균 (µs)</th><th>평균 FPS</th><th>하위 1%</th></tr></thead><tbody>'+rows+'</tbody></table></section>'+
 '<footer><p>가로선은 각 실행에서 완전히 수집된 11개 구간의 최솟값과 최댓값입니다. 점은 프레임 수로 가중한 평균입니다. FPS는 전체 60초에서 계산했습니다. 하위 1%는 가장 느린 1%의 평균 프레임 시간을 FPS로 환산했습니다.</p>'+
 '<p>21~36차의 표에 포함된 실행은 같은 마스크를 사용했습니다. 나머지 셰이더와 계측 방식, 시점과 조명은 일부 다릅니다. 29차와 37차의 화면 정합 검사도 통과하지 못해 화질이나 전체 성능 개선을 단정할 수 없습니다.</p>'+
 '<a href="../lmb-profile/frames-29-37.html">두 실행의 프레임 시간 보기</a> · <a href="history.json">집계 원문</a> · <a href="three-way/result.json">세 버전의 합성 시험</a></footer></html>\n';
}
if(import.meta.main){
 const [op,...args]=process.argv.slice(2);
 assert(!args.length&&['write','verify'].includes(op));
 const bytes=page(),path=join(dir,'history.html');
 if(op==='write')fresh(path,bytes);
 assert.equal(read(path).toString(),bytes);
}
