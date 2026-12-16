// Compare only closed reports. A total taken after stop cannot be inferred
// from the last periodic sample. No extrapolation to the whole minute.
import assert from 'node:assert/strict';

const fields=['drains','multi','matched','uploads','hosts','retired','skipped'];
const re=/^(\S+Z)\s+INFO\s+\S+:\s+Jjamppong LMB retain v1 drains=(\d+) multi=(\d+) matched=(\d+) uploads=(\d+) hosts=(\d+) retired=(\d+) skipped=(\d+)$/;
function between(a,b){
 const d=Object.fromEntries(fields.map(k=>[k,b[k]-(a?.[k]??0)]));
 assert(Object.values(d).every(n=>Number.isSafeInteger(n)&&n>=0),'invalid or decreasing counters');
 assert(d.uploads===d.hosts&&d.retired+d.skipped===d.uploads,'missing reference');
 assert(d.retired>=d.drains&&d.drains>=d.multi&&d.multi>=d.matched&&d.matched<=d.skipped);
 assert((d.uploads===0)===(d.drains===0)&&(d.skipped===0)===(d.matched===0));
 assert(d.uploads>=d.drains+d.multi);
 return {from:a?.utc??'start',to:b.utc,...d};
}
export function retainStats(log,window,on){
 const lines=log.split(/\r?\n/).filter(s=>s.includes('Jjamppong LMB retain'));
 if(!on){assert.equal(lines.length,0,'unexpected upload retirement change');return null}
 const reports=lines.map(line=>{
   const m=re.exec(line);
   assert(m&&Number.isFinite(Date.parse(m[1])),'missing upload counters');
   return {utc:m[1],...Object.fromEntries(fields.map((k,i)=>[k,Number(m[i+2])]))};
 });
 for(const [i,row] of reports.entries()){
   assert(i===0||Date.parse(reports[i-1].utc)<Date.parse(row.utc));
   between(reports[i-1],row);
 }
 const start=Date.parse(window.startUtc),end=Date.parse(window.endUtc);
 const rows=reports.filter(s=>Date.parse(s.utc)>start&&Date.parse(s.utc)<end);
 assert(rows.length>=2&&Date.parse(reports[0].utc)<start&&Date.parse(reports.at(-1).utc)>=end,'incomplete sampling');
 const first=rows[0],last=rows.at(-1);
 const coveredMs=Date.parse(last.utc)-Date.parse(first.utc);
 assert(coveredMs>=39000,'insufficient measured coverage');
 return {samples:reports.length,within:rows.length,coveredMs,
  during:between(first,last),toFirst:between(null,first),cumulative:between(null,reports.at(-1))};
}
