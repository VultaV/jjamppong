// Audit buckets from heapfeed::lie_line. These are post-staging distances, not
// an eligibility list for coalescing, and are independent of queue gap timing.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,openSync,readSync,closeSync} from 'node:fs';
import {join,resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const marker="the fed graphics heap's copies by where they lie (LARP_CARD_TIMES)";
const payload=/^([0-9]+\.\d) sends of ([0-9]+\.\d) copies; sorted by where they go in their send, each against the furthest byte those before it reach: ([0-9]+\.\d) begin +before it, ([0-9]+\.\d) at it \(([0-9]+\.\d) of them with their upload pieces touching too\), ([0-9]+\.\d) within 64 bytes +behind it \((\d+) bytes between\), ([0-9]+\.\d) within 4096 \(([0-9]+\.\d) KB between\), ([0-9]+\.\d) further; the first of +each send and those further make ([0-9]+\.\d) blocks$/;
const round=x=>Number(x.toFixed(4));
export function gapRange(count,kb){
  // For N gaps and B bytes in the (64,4096] bucket, a gap >2048
  // can add at most 2048 over 2048 and needs at least 1984 over 65.
  // Inputs are independently rounded to 0.1 per frame. KB = 1000 bytes.
  assert([count,kb].every(x=>Number.isFinite(x)&&x>=0));
  const low=Math.max(0,count-.05),high=count+.05;
  const loBytes=Math.max(0,(kb-.05)*1000),hiBytes=(kb+.05)*1000;
  assert(loBytes<=4096*high+1e-6&&hiBytes>=65*low-1e-6,'gap bytes inconsistent');
  return [Math.max(0,(loBytes-2048*high)/2048),
    Math.max(0,Math.min(high,(hiBytes-65*low)/1984))];
}
export function parseHeapLine(line){
  const split=line.split(marker+', per frame: ');
  assert(split.length===2&&split[0].endsWith('larp_gpu::heapfeed: '),'invalid marker');
  const match=payload.exec(split[1].trimEnd());assert(match,'invalid LARP_CARD_TIMES row');
  const [sends,copies,overlap,touch,same,near,bytes,group,kb,far,blocks]=match.slice(1).map(Number);
  assert(Math.abs(copies-sends-overlap-touch-near-group-far)<=.35001&&
    Math.abs(sends+far-blocks)<=.15001&&same<=touch&&bytes<=64*(near+.05)+.5,'bucket count mismatch');
  const [min,max]=gapRange(group,kb);
  return {sends,copies,overlap,touch,same,near,group,kb,far,min,max};
}
function stats(a){
  a.sort((x,y)=>x-y);
  const n=a.length;
  return {median:round((a[(n-1)>>1]+a[n>>1])/2),mean:round(a.reduce((s,x)=>s+x,0)/n)};
}
const pinned=[
  ['atlas-visibility','2026-12-15T05-58-30-755Z','4bd983163e5a5676fcef5d13b4ceef151a427f90f7d343aaa1c4771fe96319f2'],
  ['atlas-performance','2026-12-15T06-42-21-683Z','148f3b61573e970569aa081f4d3e137f180c4a04dac626011ebfb958d968bb0e']
];
function audit([mode,run,sha]){
  const load=k=>JSON.parse(readFileSync(join(root,'reports/atlas',mode+'-300-'+k+'.json')));
  const win=load('window'),card=load('card-times'),m=win.snapshot['play.log.err'];
  assert.equal(m.sha256,sha);assert(m.bytes>0&&m.bytes<16*1024*1024&&win.status==='matched');
  const fd=openSync(join(root,'play-atlas/logs',run+'-4k60-'+mode,'play.log.err'),'r');
  const buf=Buffer.alloc(m.bytes);
  try{for(let pos=0;pos<m.bytes;){const n=readSync(fd,buf,pos,m.bytes-pos,pos);assert(n>0);pos+=n}}
  finally{closeSync(fd)}
  assert.equal(createHash('sha256').update(buf).digest('hex'),sha);
  const {startExcluded:start,endIncluded:end}=win.window,lines=buf.toString().split('\n');
  for(const a of [start,end])assert(lines[a.line-1].includes('times between presents over ')&&
     Date.parse(lines[a.line-1].split(' ')[0])===Date.parse(a.utc));
  const rows=lines.slice(start.line,end.line).filter(s=>s.includes(marker)).map(parseHeapLine);
  assert(rows.length>=250&&card.frames===win.present.intervals);
  const wait=card.submittedWaits.find(x=>x.name==='behind a wait for the copy queue');
  const gaps=card.betweenLists.find(x=>x.name==='between lists');
  assert([gaps,wait].every(x=>x.framesListed===card.frames));
  return {mode,sha,rows:rows.length,frames:card.frames,
    counts:Object.fromEntries(Object.keys(rows[0]).map(k=>[k,stats(rows.map(r=>r[k]))])),
    ms:{gap:gaps.printedContributionMsPerFrame,waitTagged:wait.printedContributionMsPerFrame,
      lateSubset:wait.listedLateMsPerFrame}};
}
export function auditPair(){
 return {runs:pinned.map(audit),limits:[
  'Copies per frame, unweighted report statistics. KB uses 1000 bytes. Same means destination and source both contiguous.',
  'Group = 65..4096 byte gaps after staging. Min/max bound only the 2049..4096 subset under rounded bucket totals. Eligible CPU spans, ownership, flush budgets and actual savings remain unknown.',
  'Frame-weighted timing labels overlap. Neither waitTagged nor lateSubset quantifies removable time.'
 ]};
}
if(import.meta.main)console.log(JSON.stringify(auditPair(),null,2));
