// Offline replay of the two FSR Quality camera minutes. The shader load,
// recorded dispatches and GPU samples establish different facts.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {fingerprint,variant} from '../goal-cone/variant.mjs';
import {metrics} from './lmb-anchor-metrics.mjs';
import {groups} from './lmb-gpu-review.mjs';
import {profileEngine,profileSource} from './pilot-quality.mjs';
import {location} from './pilot-review.mjs';
import {blake3} from './remat-cache.mjs';
import {sha} from './shadow-local.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {priorAudit} from './warm.mjs';
import {parseWater} from './water-log.mjs';

const dir=join(base,'reports/vram/lmb-profile');
const candidate=join(base,'variants/lmb-water-31');
const generator='1aa247ed3653b616';
const file=generator+'.compute.dxil';
const original='390ffec10220d516bfd2aa332ad335ef0f5f6582a26103cc7ea283abb41088c7';
const round=n=>+n.toFixed(6);
const json=p=>JSON.parse(read(p));
const passes=[
  {shader:generator,role:'GenerateTiles',kind:'direct',variant:'replacement',calls:1},
  {shader:'5dc3b25986622949',role:'Tiled',kind:'indirect',variant:'translation',calls:1},
  {shader:'6f225b641c5b0708',role:'Tiled_LocalLights',kind:'indirect',variant:'translation',calls:1},
  {shader:'cad2edef5ecea3ba',role:'Transmission',kind:'indirect',variant:'translation',calls:4}
];

export function waterSelection(log,n,folder,pair,window){
  assert(n===29||n===31);
  assert.equal(folder,n===29?variant:candidate);
  assert.equal(pair.file,file);
  assert.equal(pair.before,original);
  assert(/^[0-9a-f]{64}$/.test(pair.after)&&pair.before!==pair.after,'unchanged or invalid shader');
  const path=join(folder,file),bytes=read(path),digest=sha(bytes);
  assert.equal(digest,n===29?pair.before:pair.after,'selected file differs from pack');
  const blake3Prefix=blake3(bytes).toString('hex').slice(0,16),vkd3dHash=fingerprint(bytes);
  const lines=log.split(/\r?\n/);
  const one=s=>{
    const found=lines.filter(line=>line.includes(s));
    assert.equal(found.length,1,s);
    return found[0];
  };
  const begin=one('camera minute v1 event="begin"');
  const load=one('shader replacements: folder read folder=');
  assert(load.endsWith('folder='+folder+' usable=95 with_structure_views=64 with_interface=6 refused=0'),'unexpected replacement inventory');
  assert(!/shader replacement refused|shader replacement not used:|retrying without shader replacements|retrying with the translation|screen effects left out: the program does not translate/.test(log),'runtime fallback');
  const tag='shader replaced hash="'+generator+'"';
  const expected=' INFO larp_gpu::shader_replace: '+tag+' stage="compute" file='+path+' size='+bytes.length+
    ' blake3='+blake3Prefix+' vkd3d_hash='+vkd3dHash+' digest="kept" ';
  const hits=lines.filter(s=>s.includes(tag));
  assert(hits.length,'missing water shader load');
  const utc=s=>s.split(' ',1)[0],time=s=>Date.parse(utc(s));
  for(const hit of hits){
    assert(hit.includes(expected),'water shader path, fingerprint or digest mismatch');
    assert(time(load)<=time(hit)&&time(hit)<time(begin)&&time(hit)<Date.parse(window.startUtc),'late water shader load');
  }
  return {status:n===29?'cone':'water-slice',runtimeStatus:'shader replaced',stage:'compute',load,shader:generator,file:path,bytes:bytes.length,
    sha256:digest,blake3Prefix,vkd3dHash,digest:'kept',loadedUtc:hits.map(utc)};
}

export function waterCommands(log,window,gpu){
  const {first,last,frames,seconds}=window;
  assert(Number.isSafeInteger(first)&&first>0&&last-first+1===frames&&frames>2&&frames<=1e5&&seconds>0);
  const {batches,anchors,lastDrain,flags}=parseWater(log);
  assert(batches===anchors&&lastDrain>last,'water counter window not closed');
  assert(flags.hostRtOn&&!flags.hostRtOff&&!flags.deviceFaultMarker&&!flags.panicMarker);
  assert(flags.presentationSamples&&!flags.samplesWithFg&&!flags.samplesRequestingFg,'unexpected FG route');
  const {card,queues}=gpu;
  assert(card.reports>0&&card.frames>0&&card.missingMarks.reportsAbovePrintedZero===0);
  assert.equal(queues.graphics.framesWithKinds,card.frames);
  assert.equal(queues.compute.framesWithKinds,0,'unexpected work on second queue');
  // parseWater already verified the full batch schema, drops, spans, totals
  // and command shapes. One counter can span adjacent drains. Add it once
  // per observation, clipping inclusive ranges to the full camera minute.
  const counts=new Map(passes.map(p=>[p.shader,Array(frames).fill(0)]));
  for(const line of log.split(/\r?\n/)){
    const m=/larp_gpu::water_report: Jjamppong water (direct|indirect) v1 (.*) counts=(.+)$/.exec(line);
    if(!m)continue;
    const row=Object.fromEntries([...m[2].matchAll(/(\w+)="?(\w+)"?/g)].map(x=>[x[1],x[2]]));
    const pass=passes.find(p=>p.shader===row.shader);
    if(!pass)continue;
    for(const [a,b,n] of JSON.parse(m[3])){
      if(a>last||b<first)continue;
      assert(m[1]===pass.kind&&row.variant===pass.variant&&+row.calls===pass.calls,'unexpected water variant or dispatch');
      if(pass.kind==='direct')assert.deepEqual([+row.gx,+row.gy,+row.gz],[20,12,1],'tile grid changed');
      else assert.equal(+row.limit,1,'unexpected indirect command limit');
      const values=counts.get(pass.shader);
      for(let i=Math.max(a,first);i<=Math.min(b,last);i++)values[i-first]+=n;
    }
  }
  const programs=passes.map(pass=>{
    const values=counts.get(pass.shader),thirds=[0,0,0];
    values.forEach((v,i)=>thirds[Math.floor(3*i/frames)]+=v);
    const commands=thirds.reduce((s,n)=>s+n,0);
    if(pass.role!=='Transmission')assert(thirds.every(n=>n>0),'missing camera-third commands for '+pass.shader);
    const entry=queues.graphics.entries.find(e=>e.stage==='compute'&&e.hash===pass.shader);
    const timed=entry?{reports:entry.reports,framesListed:entry.framesListed,
      listedMsPerFrame:entry.listedMsPerFrame,allReports:entry.reports===card.reports}:null;
    return {...pass,...(pass.kind==='direct'?{grid:[20,12,1]}:{limit:1}),commands,apiCalls:commands*pass.calls,
      commandsPerSecond:round(commands/seconds),perCounter:round(commands/frames),counters:values.filter(Boolean).length,
      multiple:values.filter(v=>v>1).length,commandsByThird:thirds,gpu:timed};
  });
  return {batches,lastDrain,programs};
}

function inputs(n,where,receipt){
  const {req,folder,arm}=where;
  const {balance,waterSlice,...settings}=req;
  assert.equal(balance,'lmb-pad-'+n);
  assert.equal(waterSlice,n===31?receipt:undefined);
  if(n===29)assert.equal(sha(read(join(folder,'input-pad-29.json'))),'84c3f55bb6148b2c8ef354a4aba572b0a0d8503491b7134078662b7dd2d0ae89');
  assert(req.sha256===profileEngine&&req.verified.engine===profileEngine&&req.verified.source===profileSource);
  assert(req.mode==='quality'&&req.rt==='hardware'&&req.fg===false&&req.cap===60&&req.waterReport);
  assert.deepEqual(json(join(folder,'seed-'+arm+'.json')),{slots:req.slots,digest:req.inputSha256,fullDigest:req.fullDigest});
  const {mode,...cache}=json(join(folder,'warm-'+arm+'.json'));
  assert.equal(mode,balance);
  const {blake3Checked,blake3Proof,...inventory}=cache;
  assert.equal(cache.snapshotSha256,req.snapshotSha256);
  assert.equal(blake3Checked,false);
  assert.deepEqual(blake3Proof,priorAudit(read(join(folder,'warm-pad-3.json')),inventory));
  return {settings,cache};
}

async function sample(n,pair,pack){
  const id='lmb-pad-'+n,where=location(id),conditions=inputs(n,where,pack.receipt);
  const receipt=k=>read(join(dir,k+'-'+n+'.json'));
  const metricsRaw=receipt('metrics'),reviewRaw=receipt('review'),gpuRaw=receipt('gpu');
  const m=await metrics(String(n));
  assert.deepEqual(JSON.parse(metricsRaw),m);
  const raw=read(join(where.run,'play.log.err')),log=raw.toString();
  assert.equal(sha(raw),m.logSHA256);
  assert.equal(sha(reviewRaw),m.reviewSHA256);
  const {window:w,save,dispatches}=JSON.parse(reviewRaw);
  assert.equal(save,conditions.settings.fullDigest);
  assert(w.targetFps===60&&w.minLow1Fps===50&&w.low1Fps===m.tail.low1Fps&&dispatches>=2);
  const gpu=JSON.parse(gpuRaw);
  assert.deepEqual(gpu,{id,exe:profileEngine,logSHA256:m.logSHA256,reviewSHA256:m.reviewSHA256,
    labelSHA256:sha(read(join(import.meta.dirname,'lmb-pass-labels.json'))),window:m.window,...groups(log,m.window)});
  const shader=waterSelection(log,n,n===29?variant:pack.folder,pair,w);
  const commandEvidence=waterCommands(log,w,gpu);
  const {frames,reports,firstReportUtc,lastReportUtc}=gpu.card;
  const trial={id,shader,...commandEvidence,logSHA256:m.logSHA256,reviewSHA256:m.reviewSHA256,
    metricsSHA256:sha(metricsRaw),gpuSHA256:sha(gpuRaw),window:m.window,seconds:w.seconds,low1Fps:w.low1Fps,
    low1Count:w.low1Count,p99ms:w.p99ms,bothRatesMet:w.bothRatesMet,fsrDispatchSamples:dispatches,
    gpuReports:{frames,reports,firstReportUtc,lastReportUtc,graphicsMsPerFrame:gpu.queues.graphics.perFrame.total}};
  return {conditions,trial};
}

export async function waterReview(){
  const {waterPackage}=await import('./lmb-water-pack.mjs');
  const pack=waterPackage(),manifest=read(join(dir,'pack-31.json'));
  assert.equal(pack.folder,candidate);
  assert.equal(pack.receipt,sha(manifest));
  const {pairs}=JSON.parse(manifest);
  assert.equal(pairs.length,1);
  const control=await sample(29,pairs[0],pack),trial=await sample(31,pairs[0],pack);
  assert.deepEqual(trial.conditions,control.conditions,'different save, cache or settings');
  const a=control.trial,b=trial.trial;
  const listedMsPerFrame=Object.fromEntries(a.programs.map(({shader,gpu},i)=>{
    const other=b.programs[i].gpu;
    return [shader,gpu?.allReports&&other?.allReports?round(other.listedMsPerFrame-gpu.listedMsPerFrame):null];
  }));
  return {schema:1,receipt:pack.receipt,...control.conditions,control:a,trial:b,
    differences:{fps:round(b.window.fps-a.window.fps),low1Fps:round(b.low1Fps-a.low1Fps),p99ms:round(b.p99ms-a.p99ms),
      graphicsMsPerFrame:round(b.gpuReports.graphicsMsPerFrame-a.gpuReports.graphicsMsPerFrame),listedMsPerFrame},
    scope:'Trial minus control. Full-minute performance and recorded CPU commands by present counter. An indirect call may have no work. GPU timings cover complete group reports only. Null program time means no listed group at the 25 us/frame threshold. Program deltas require listing in every report of both trials. Neither command counts nor timings establish image quality or a causal gain.'};
}
if(import.meta.main){
  const [op,...rest]=process.argv.slice(2);
  assert(!rest.length&&['write','verify'].includes(op));
  const report=await waterReview(),out=join(dir,'water-29-31.json');
  if(op==='write')fresh(out,JSON.stringify(report,null,2)+'\n');
  assert.deepEqual(json(out),report);
  console.table([report.control,report.trial].map(t=>({id:t.id,fps:t.window.fps,low1:t.low1Fps,p99ms:t.p99ms,
    ...Object.fromEntries(t.programs.map(p=>[p.role,p.commands]))})));
}
