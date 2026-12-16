// Offline correlation for the 40th trial. No game launch or input.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {stage} from './water-stage.mjs';
import {location} from './pilot-review.mjs';
import {flightArm,flightEngine,flightSource,validateFlight} from './pilot-quality.mjs';
import {snapshot} from './lmb-qobserve-review.mjs';
import {fromLog} from './lmb-preset-evidence.mjs';
import {relay} from './lmb-qobserve-incident.mjs';
import {batches} from './lmb-flight40-events.mjs';
const lab=join(base,'reports/vram/lmb-flight');

export function correlate(text,exit){
 const facts=relay(text,exit),rows=batches(text);
 assert.equal(rows.length,2);
 const [a,b]=rows;
 assert.deepEqual(a,b,'queue state changed');
 const s=facts.samples[0].sample;
 assert.equal(a.end.why,'slow');
 assert.equal(a.end.q,0);
 assert.equal(a.end.missing,0);
 assert.equal(a.end.target,+s.target);
 assert.equal(a.end.last,+s.gfx_sent);
 const log=text.split(/\r?\n/);
 // Pair by interval as well as target. Never use the bootstrap sample.
 for(const [i,sample] of facts.samples.entries()){
   const upper=(facts.samples[i+1]??facts.fault).line-1;
   assert.deepEqual(batches(log.slice(sample.line,upper).join('\n')),[rows[i]]);
 }
 const at=a.rows.findIndex(r=>r.id===a.end.target);
 assert(at>=1);
 const lastDone=a.rows[at-1],next=a.rows[at];
 assert.equal(lastDone.id,+s.gfx_done);
 assert.equal(next.kind,1);
 assert.equal(next.lists,1);
 assert.equal(next.runs,1);
 assert.equal(next.ordinal,0);
 assert.equal(next.frame+1,facts.stalled.values[1]);
 assert.equal(a.rows.at(-1).started,+s.started);
 assert.equal(a.rows.at(-1).finished,+s.finished);
 assert(a.rows.every(r=>r.copy<=+s.copy_done&&r.other<=+s.compute_done));
 assert.equal(a.classification,'no-outstanding-page-wait-observed');
 assert.equal(a.page.waits,0);
 assert.equal(a.page.published,0);
 assert(a.rows.every(r=>r.pending===0&&r.waits===0));
 const hitchLines=log.slice(facts.drained.line,facts.samples[0].line-1)
   .filter(l=>l.includes('hitch: frame interval exceeded threshold'));
 assert.equal(hitchLines.length,1);
 const l=hitchLines[0],ms=key=>Number(new RegExp(' '+key+'=([0-9.]+) ').exec(l)?.[1]);
 const printed=l.split(' ')[0],dt=ms('dt_ms'),present=ms('present_ms');
 assert(present>0&&dt>=present);
 return {facts,first:a,secondIdentical:true,firstIncomplete:next,lastDone,
   hitch:{printed,dt,present,draws:ms('draws'),
     approximateStartToFirstSampleMs:Date.parse(facts.samples[0].at)-Date.parse(printed)+present},
   scope:'Last complete and first outstanding graphics fence. Counts do not name the submitting call or identify a failed shader. Present time is a temporal correlation only.'};
}

export function audit(){
 const {req,run,folder,arm,frames}=location(flightArm);
 assert(validateFlight(req)&&req.sha256===flightEngine);
 const src=stage(false,'flight');
 assert.deepEqual(src,JSON.parse(read(join(lab,'stage.json'))));
 assert.equal(src.output,flightSource);
 const log=read(join(run,'play.log')),err=read(join(run,'play.log.err'));
 const exit=JSON.parse(read(join(run,'exit.json')));
 const details=correlate(err.toString(),exit);
 const quality=snapshot(log.toString(),fromLog(log.toString()));
 const old=JSON.parse(read(join(base,'reports/vram/lmb-qobserve/quality.json')));
 assert.equal(req.fullDigest,old.save);
 assert.deepEqual(quality,old.rows.map(({key,before,after,override})=>({key,before,after,override})));
 const commands=read(join(folder,'check-'+arm+'.jsonl')).toString().trim().split(/\r?\n/).map(JSON.parse);
 assert.equal(commands.length,1);
 const [p]=commands;
 assert(p.seq===1&&p.action==='player'&&p.status==='released'&&p.changed&&!p.playerAfter);
 assert.equal(read(join(frames,'bench','step-001.txt')).toString(),p.before[1]+' player\n');
 const mem=read(join(lab,'memory-40.ndjson'));
 const samples=mem.toString().trim().split(/\r?\n/).map(JSON.parse);
 assert(samples.length&&samples.every((r,i)=>r.sample===i&&r.package==='play-lmb-flight'&&
   r.birthUtc===samples[0].birthUtc&&Number.isSafeInteger(r.dedicatedBytes)&&Number.isSafeInteger(r.systemCommitRemainingBytes)));
 const [begin,end]=details.facts.samples.map(s=>Date.parse(s.at));
 const tail=samples.filter(r=>Date.parse(r.gpu3dBeginUtc)>begin&&Date.parse(r.gpu3dEndUtc)<end);
 assert(tail.length&&tail.every(r=>Number.isFinite(r.gpu3dPercent)));
 return {trial:flightArm,source:flightSource,engine:flightEngine,save:req.fullDigest,
   sha:{log:sha(log),err:sha(err),memory:sha(mem)},completed:false,gameplayFps:null,low1Fps:null,
   commands,quality,sameFirstSettingsAs39:true,...details,memory:{samples:samples.length,
     maxDedicatedBytes:Math.max(...samples.map(r=>r.dedicatedBytes)),
     minSystemCommitRemainingBytes:Math.min(...samples.map(r=>r.systemCommitRemainingBytes)),
     betweenFenceSamples:tail.length,maxGpu3dPct:Math.max(...tail.map(r=>r.gpu3dPercent))}};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op));
 const result=audit(),file=join(lab,'flight.json');
 if(op==='write')fresh(file,JSON.stringify(result,null,2)+'\n');
 assert.deepEqual(result,JSON.parse(read(file)));
 console.log(result.firstIncomplete,result.hitch,result.memory);
}
