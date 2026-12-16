// Reproduce the failure from closed files. No controls, no relaunch, no FPS.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {fenceSample} from './lmb-relay-review.mjs';
import {qobserveArm,qobserveEngine,validateQobserve} from './pilot-quality.mjs';
import {location} from './pilot-review.mjs';
import {phase} from './water-auto.mjs';
export function relay(log,exit){
 assert(exit.code===0x887a0005&&exit.signal===null&&phase(log,true)==='fault');
 assert(!/GPU page fault\b|device removed:|page fault at GPU address|host GPU device removed|Jjamppong camera minute v1/i.test(log));
 const lines=log.split(/\r?\n/);
 function once(re){
   const matches=lines.flatMap((line,i)=>{
     const m=re.exec(line);
     return m?[{at:line.split(' ')[0],line:i+1,values:m.slice(1).map(Number)}]:[];
   });
   assert.equal(matches.length,1,re.source);
   return matches[0];
 }
 const drained=once(/pipelines: startup queue drained/);
 const stalled=once(/no frame begun for (\d+) s \(frame (\d+)\)/);
 const fault=once(/ERROR larp_gpu::host: card wait for the relay exceeded LARP_CARD_WAIT_BOUND_S after (\d+) s, submissions started (\d+), finished (\d+)/);
 const samples=lines.flatMap((line,i)=>line.includes('Jjamppong LMB relay v1 ')?
   [{line:i+1,at:line.split(' ')[0],sample:fenceSample(line)}]:[]);
 assert.equal(samples.length,2);
 const [first,last]=samples;
 assert.deepEqual(first.sample,last.sample);
 const f=first.sample;
 assert(f.queue==='graphics'&&f.state==='behind'&&f.invalid_mask==='0');
 assert(BigInt(f.target)===BigInt(f.gfx_done)+1n&&BigInt(f.gfx_sent)>=BigInt(f.target));
 assert(f.copy_sent===f.copy_done&&f.tiles_sent===f.tiles_done&&f.compute_sent===f.compute_done);
 assert.deepEqual(fault.values,[30,Number(f.started),Number(f.finished)]);
 const times=[drained,first,stalled,last,fault,exit].map(e=>Date.parse(e.at));
 assert(times.every((t,i)=>Number.isFinite(t)&&(!i||t>=times[i-1])));
 const betweenMs=times[3]-times[1];
 assert(betweenMs>=24000);
 return {drained,stalled,samples,betweenMs,fault,exit};
}
export function incident(){
 const {req,run,folder,arm,frames}=location(qobserveArm);
 assert(validateQobserve(req));
 const raw=read(join(run,'play.log.err')),exit=JSON.parse(read(join(run,'exit.json')));
 const facts=relay(raw.toString(),exit);
 const events=read(join(folder,'check-'+arm+'.jsonl')).toString().trim().split(/\r?\n/).map(JSON.parse);
 assert(events.length===1&&events[0].seq===1&&events[0].action==='player'&&events[0].status==='released'&&events[0].changed&&!events[0].playerAfter);
 assert.equal(read(join(frames,'bench','step-001.txt')).toString(),events[0].before[1]+' player\n');
 const mem=read(join(base,'reports/vram/lmb-qobserve/memory-39.ndjson'));
 const rows=mem.toString().replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(JSON.parse);
 assert(rows.length>0&&rows.every((r,i)=>r.sample===i&&r.package==='play-lmb-qobserve'&&r.birthUtc===rows[0].birthUtc&&
   Number.isSafeInteger(r.dedicatedBytes)&&Number.isSafeInteger(r.systemCommitRemainingBytes)));
 const tail=rows.filter(r=>Date.parse(r.gpu3dBeginUtc)>Date.parse(facts.samples[0].at)&&Date.parse(r.gpu3dEndUtc)<Date.parse(facts.samples[1].at));
 assert(tail.length&&tail.every(r=>Number.isFinite(r.gpu3dPercent)));
 return {trial:qobserveArm,engine:qobserveEngine,errSha256:sha(raw),memorySha256:sha(mem),status:'relay-timeout',
   completed:false,gameplayFps:null,firstApplyOnly:true,events,...facts,
   memory:{samples:rows.length,maxDedicatedBytes:Math.max(...rows.map(r=>r.dedicatedBytes)),
     minCommitRemainingBytes:Math.min(...rows.map(r=>r.systemCommitRemainingBytes)),
     betweenFenceSamples:tail.length,maxGpu3dPct:Math.max(...tail.map(r=>r.gpu3dPercent))},
   scope:'A relay wait timed out. Two equal samples are observations, not proof of a hardware reset, page fault, or root cause.'};
}
