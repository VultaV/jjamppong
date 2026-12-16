// Pair at the counter interval level. Never add peaks or normalize the sum
// to 100%. Totals describe one Windows physical 3D engine, not GPU pass times.
import assert from 'node:assert/strict';
const ms=s=>{
  assert(typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,7})?Z$/.test(s));
  const n=Date.parse(s);assert(Number.isFinite(n));return n;
};
const round=n=>Number(n.toFixed(5));
const fields=['gamePct','dwmPct','otherPct','totalPct'];
export function account(rows,window){
  assert(Array.isArray(rows)&&rows.length>0);
  const lo=ms(window?.startUtc??rows[0].t0),hi=ms(window?.endUtc??rows.at(-1).t1);
  assert(hi>lo);
  const weighted=[0,0,0,0];
  let through=-Infinity,coveredMs=0,samples=0,changed=0,invalidSamples=0,maxTotal=0;
  for(const row of rows){
    const a=ms(row.t0),b=ms(row.t1);
    assert(b>a&&a>=through,'overlap or reversed sample');
    through=b;
    const d=Math.min(hi,b)-Math.max(lo,a);
    if(d<=0)continue;
    for(const k of ['added','removed','invalid','paired'])assert(Number.isSafeInteger(row[k])&&row[k]>=0);
    if(row.added+row.removed)changed++;
    if(row.invalid||!row.paired||row.gamePct===null||row.totalPct===null||b-a>2000){
      invalidSamples++;continue;
    }
    const f=fields.map(k=>row[k]);
    assert(f.every(n=>Number.isFinite(n)&&n>=0));
    assert(Math.abs(f[0]+f[1]+f[2]-f[3])<1e-4,'bad sum');
    f.forEach((v,i)=>weighted[i]+=d*v);
    maxTotal=Math.max(maxTotal,f[3]);
    coveredMs+=d;samples++;
  }
  assert(coveredMs>0&&coveredMs<=(hi-lo));
  const pct=Object.fromEntries(fields.map((k,i)=>[k,round(weighted[i]/coveredMs)]));
  return {...pct,maxTotal:round(maxTotal),samples,changed,invalidSamples,coveredMs,spanMs:hi-lo,
      coveragePct:round(100*coveredMs/(hi-lo)),continuous:coveredMs===hi-lo,causalSpeedup:null};
}
