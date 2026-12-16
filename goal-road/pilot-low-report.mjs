// Offline replay only. Cross-check their old 30-second and motion windows,
// retaining every screenshot, hitch and microsecond in the new minute.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {measure} from './pilot-pair.mjs';
import {lowFloor} from './pilot-lows.mjs';
import {sha} from './shadow-local.mjs';
import {entry} from './pilot-latency.mjs';

const root=join(base,'reports/vram/lmb-qs');
const json=p=>JSON.parse(read(join(root,p)));
const labels=['native','quality','titleFlags','gpuTrace','priorDraws','planOnly'];
export async function collect(){
 const rows=[];
 const old=json('pair-6-7.json');
 for(const [i,variant] of labels.entries()){
   const n=i+6,mem=join(base,'reports/vram/lmb-'+(n===6?'idle':'qs'),'memory-'+n+'.ndjson');
   const {req,results:r}=await measure('lmb-pad-'+n,mem,{minute:true});
   const exit=JSON.parse(read(join(r.run,'exit.json')));
   assert(exit.code===0&&exit.signal===null&&!r.deviceFault);
   assert.equal(req.fullDigest,old.saveDigest);
   assert(req.rt==='hardware'&&req.fg===false&&req.cap===(n===6?30:60));
   const archive=n===6?old.native:json('latency-'+n+'.json').results;
   assert.equal(archive.id,r.id);
   assert.equal(archive.exe,r.exe);
   for(const w of ['active','still']){
     for(const k of ['first','last','frames','fps','p99ms','traceHash'])assert.equal(r[w][k],archive[w][k]);
   }
   const log=read(join(r.run,'play.log.err'));
   assert.equal(sha(log),r.logPrefixHash);
   const start=entry(log.toString());
   rows.push({n,variant,baseline:n===6||n===7,cap:req.cap,profile:req.tracePreset??null,
     launch:{over100:start.over100,worstMs:start.hitches[0]?.dt_ms??null},...r});
 }
 return {schema:1,save:old.saveDigest,lowFloor,rows,
   scope:'Local Present intervals, RT on, FG off. First 60 s from first pan observation. Active and still overlap this period. No frames removed. Startup spikes separate.',
   portwatchScore:null,ps5ProComparison:null};
}
if(import.meta.main){
 const mode=process.argv[2];
 assert(process.argv.length===3&&['write','verify'].includes(mode));
 const r=await collect();
 const path=join(root,'lows-6-11.json');
 if(mode==='write')fresh(path,JSON.stringify(r,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(path)),r);
 for(const {n,variant,active,still,mixed,launch} of r.rows){
   console.log(n,variant,...[mixed,active,still].map(w=>[w.fps,w.low1Fps,w.slowSaved,w.low1Count].join('/')),launch);
 }
}
