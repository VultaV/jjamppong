// Fail closed. This is an offline diagnostic, with no launcher imports.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {parseDred} from '../goal-incident/readDred.mjs';
const base=resolve(import.meta.dirname,'..');
const current='play-lmb/logs/2026-12-15T16-46-43-536Z-4k60-lmb-pad-12';
const files=['play-amd2/logs/2026-12-14T14-39-56-480Z-clear/play.log.err',
 'reports/amd3-gpu-20261215-082335/play.log.err',current+'/play.log.err'];
const read=p=>readFileSync(join(base,p));
const hash=buf=>createHash('sha256').update(buf).digest('hex');
export function incident(){
 const runs=files.map(file=>{
   const buf=read(file);
   const d=parseDred(buf.toString());
   assert(d.breadcrumbs.partial.length===1);
   return {file,sha256:hash(buf),...d};
 });
 const shared=(...ids)=>[...new Set(runs[ids[0]].breadcrumbs.partial[0].pipelines)].filter(s=>ids.every(i=>runs[i].breadcrumbs.partial[0].pipelines.includes(s)));
 const req=JSON.parse(read(current+'/request.json')),exit=JSON.parse(read(current+'/exit.json'));
 assert(req.balance==='lmb-pad-12'&&req.submissionSplit===2&&req.memory.LARP_SEND_AS_PREPARED==='1');
 assert.equal(exit.code,0x887A0005);
 const log=read(files[2]).toString().split(/\r?\n/);
 const first=log.find(s=>/ (?:WARN|ERROR) .*0x887a0005/i.test(s));
 const mark=log.find(s=>s.includes('larp_gpu::host::sendprep: send as prepared: '));
 assert(mark.includes('mode="1" parts=2'));
 const stats=log.filter(s=>s.includes('send as prepared (LARP_SEND_AS_PREPARED=1) last '));
 const last=stats.at(-1);
 const splitCalls=stats.reduce((a,s)=>a+Number(/ split_calls=(\d+)/.exec(s)[1]),0);
 const gapMs=Date.parse(first.split(' ')[0])-Date.parse(last.split(' ')[0]);
 assert(splitCalls===0&&gapMs>0);
 const qa=log.filter(s=>s.includes('Jjamppong QA started '));
 assert(qa.length===1&&qa[0].endsWith(' action=Player')&&log.some(s=>/Jjamppong QA released seq=1 frame=\d+ interrupted=false/.test(s)));
 const sourceFiles=[...['request.json','exit.json','play.log.err','play.log','frametimes.us'].map(s=>current+'/'+s),
   'reports/vram/lmb-qs/memory-12.ndjson','reports/vram/lmb-pilot/check-pad-12.jsonl','play-lmb/tests/pad-12/started.json'];
 return {schema:1,runs,shared:{amd2And12:shared(0,2),amd3And12:shared(1,2),all:shared(0,1,2)},
   failedTrial:{exit,firstApiFailure:first,firstLine:log.indexOf(first)+1,setup:mark,completeReports:stats.length,
     splitCalls,lastReport:last,gapMs,executedSplit:null,confirmedControls:['player'],benchmarkValid:false,
     hashes:Object.fromEntries(sourceFiles.map(f=>[f,hash(read(f))]))},
   limits:['The fault follows the last complete scheduling report. Actual splitting in this gap is unknown.',
   'A recently freed address range is not proof of a stale reference. A partial list and its pipeline set do not identify a causal shader.']};
}
if(import.meta.main)console.log(JSON.stringify(incident(),null,2));
