// Snapshot-only limits, in MiB. A retained physical heap can have both live and idle bytes.
// Neither call counts nor the total RayTracing pool isolate eligible idle tiles.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {sha} from './shadow-local.mjs';
import {report} from './vram-trend.mjs';
const root=resolve(import.meta.dirname,'..'), M=2**20;
export function limit(row,line){
  const words=line.split(' ');
  assert(line.includes('larp_gpu::heaps: Jjamppong buffer layout kind=CardTilesFixed '));
  const read=k=>{
    const matches=words.filter(w=>w.startsWith(k+'='));
    assert.equal(matches.length,1,k);
    const v=matches[0].slice(k.length+1);
    assert(/^\d+$/.test(v)&&Number.isSafeInteger(+v));return Number(v);
  };
  const heaps=read('heaps'),total=read('total'),live=read('live'),spare=read('spare'),gaps=read('partial_free');
  assert.equal(heaps*4*M,total);
  assert.equal(total,live+spare+gaps);
  assert(heaps<=read('created')&&live%65536===0&&spare%(4*M)===0);
  const deficit=row.cardMiB-row.budgetMiB;
  // Card and budget are separately truncated. Be generous by a full MiB.
  const residual=Math.max(0,deficit-total/M-1);
  return {heaps,fixedMiB:total/M,takenMiB:live/M,emptyMiB:spare/M,holeMiB:gaps/M,
    excessAtEndMiB:deficit,residualIfEntireFixedPoolGoneMiB:residual};
}
export function estimate(){
  const trend=report(),data=readFileSync(resolve(root,trend.source.path));
  assert.equal(sha(data),trend.source.sha256);
  const lines=data.toString().replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/);
  const epochs=trend.rows.filter(r=>r.cycle>=trend.firstFullCycle&&r.atBudget===r.samples);
  const rows=epochs.map(r=>{
    // Strict cycle boundaries. Never substitute neighbouring logs for a busy sample.
    const matches=lines.slice(r.lines.sparse,r.lines.checkpoint-1).filter(s=>s.includes('buffer layout kind=CardTilesFixed ')||s.endsWith('Jjamppong buffer layout busy'));
    assert.equal(matches.length,1);
    const [line]=matches,dt=Date.parse(line.split(' ')[0])-Date.parse(r.utc);
    assert(dt>=0&&dt<=5);
    const mark={cycle:r.cycle,utc:r.utc,deltaMs:dt,rtPoolMiB:r.rtMiB};
    return line.endsWith('layout busy')?{...mark,busy:true}:{...mark,...limit(r,line)};
  });
  const ok=rows.filter(r=>!r.busy);
  return {input:trend.source,rows,available:ok.length,insufficient:ok.filter(r=>r.residualIfEntireFixedPoolGoneMiB>0).length,
    note:'Independent snapshots. A hypothetical subtraction of every fixed tile heap includes active data. It is not a viable optimization, a forecast, or a bound on indirect effects. Budget minima in the preceding 900 samples are not used.'};
}
if(import.meta.main){
 const result=JSON.stringify(estimate(),null,2)+'\n';
 if(process.argv[2]==='--save'){
   const p=resolve(root,'reports/vram/ceiling.json');
   try{writeFileSync(p,result,{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e;assert.equal(readFileSync(p,'utf8'),result)}
 }else process.stdout.write(result);
}
