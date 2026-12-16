import assert from 'node:assert/strict';
import {parse as startup,investigate} from './lmb-order85.mjs';
import {parseSent,correlate} from './lmb-sent93.mjs';

export function releases95(log,cutoff){
 const lines=log.split(/\r?\n/).filter(l=>l.includes('JJAM95 '));
 const counts={submit:0,limit:0,external:0,abandon:0};
 let maxWords=0,lastFrame=0;
 for(const line of lines){
  const m=/^(\S+Z)\s+INFO larp_gpu::list::thin: JJAM95 release=(submit|limit|external|abandon) words=(\d+) frame=(\d+)$/.exec(line);
  assert(m&&Number.isFinite(Date.parse(m[1])),'unknown release');
  const [,utc,kind,n,f]=m;
  assert(Number.isSafeInteger(+n)&&Number.isSafeInteger(+f)&&+n>0&&+f>0);
  if(kind==='limit')assert(+n>=16384);
  else assert(+n<16384);
  counts[kind]++;
  maxWords=Math.max(maxWords,+n);
  lastFrame=Math.max(lastFrame,+f);
  assert(+f<cutoff,'startup work overlaps measurement');
 }
 assert(counts.submit>0,'no reader suffix was submitted');
 return {counts,maxWords,lastFrame};
}

export function evidence95(log,cutoff){
 const p=startup(log),report=investigate(p),physical=parseSent(log,p.first);
 assert(p.first+30<cutoff);
 const order=correlate(p,physical);
 const release=releases95(log,cutoff);
 const dependent=p.rows.filter(e=>e.kind==='selected'&&e.writer!==e.list);
 const seen=new Set(physical.filter(r=>r.status===0).map(r=>r.list));
 const unpaired=dependent.filter(e=>!seen.has(e.writer)||!seen.has(e.list));
 return {order,release,startupCounts:report.counts,otherListSelections:dependent.length,unpaired:unpaired.length};
}
