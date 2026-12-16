// Replay immutable receipts only. The minute and GPU intervals have different bounds.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {blake3} from './remat-cache.mjs';
import {fingerprint,variant} from '../goal-cone/variant.mjs';
import {priorAudit} from './warm.mjs';
import {location} from './pilot-review.mjs';
import {profileEngine,profileSource} from './pilot-quality.mjs';
import {metrics} from './lmb-anchor-metrics.mjs';
import {groups} from './lmb-gpu-review.mjs';
import {compareFrames} from './camera-shift.mjs';
import {route} from './lmb-zero-compare.mjs';
import {zeroPackage} from './lmb-zero-pack.mjs';
import {boundPackage} from './lmb-zero-bind.mjs';
import {quadPackage} from './lmb-quad-pack.mjs';

const dir=join(base,'reports/vram/lmb-profile');
const expectedIDs=Object.freeze({
  25:['2dc364df5d3278b8','940c2635dc1312f4'],
  26:['002e93a6cc2aa355','96ccb14ef981fd85']
});
const json=p=>JSON.parse(read(p));
const round=x=>Number(x.toFixed(6));

// The runtime prints the first 16 BLAKE3 digits and the FNV-1 code hash.
// A folder notice alone is insufficient. Refused and postfx-skipped programs
// are present in two older controls, exclusively for an unrelated shader.
export function selected(log,n,folder,pairs,gpu){
  assert([21,22,23,25,26].includes(n));
  const modified=n===25||n===26;
  const ids=expectedIDs[modified?n:pairs[0].file.startsWith('002e')?26:25];
  const lines=log.split(/\r?\n/);
  const begin=lines.filter(s=>s.includes('camera minute v1 event="begin"'));
  assert.equal(begin.length,1);
  const time=s=>Date.parse(s.split(' ',1)[0]);
  const loads=lines.filter(s=>s.includes('shader replacements: folder read folder='));
  assert.equal(loads.length,1);
  const load=loads[0];
  const status=modified?(n===25?'quad-reuse':'shared-hit'):route(log,n,folder).status;
  if(modified){
    assert(load.endsWith('folder='+folder+' usable=95 with_structure_views=64 with_interface=6 refused=0'));
    assert(!log.includes('shader replacement refused'));
  }
  assert(!/retrying without shader replacements|retrying with the translation|screen effects left out: the program does not translate/.test(log));
  const skipped=lines.filter(s=>s.includes('shader replacement not used:'));
  assert.equal(skipped.length,n===23?1:0);
  const {card,queues:{graphics}}=gpu;
  assert(card.reports>0&&card.frames>0&&card.missingMarks.reportsAbovePrintedZero===0);
  assert.equal(graphics.framesWithKinds,card.frames);
  assert.deepEqual(pairs.map(p=>p.file),ids.map(id=>id+'.compute.dxil'));
  const programs=ids.map((id,i)=>{
    const pair=pairs[i],file=join(folder,pair.file);
    const bytes=read(file),digest=sha(bytes);
    assert.equal(digest,modified?pair.after:pair.before);
    assert.notEqual(pair.before,pair.after);
    const b3=blake3(bytes).toString('hex').slice(0,16),fnv=fingerprint(bytes);
    const notice='shader replaced hash="'+id+'"';
    const expected=notice+' stage="compute" file='+file+' size='+bytes.length+
      ' blake3='+b3+' vkd3d_hash='+fnv+' digest="kept"';
    const hits=lines.filter(s=>s.includes(notice));
    assert(hits.length>0,'no runtime replacement for '+id);
    for(const line of hits){
      assert(line.includes(' INFO larp_gpu::shader_replace: '+expected+' '),'unexpected DXIL for '+id);
      assert(time(load)<=time(line)&&time(line)<time(begin[0])&&time(line)<Date.parse(gpu.window.startUtc));
    }
    const entries=graphics.entries.filter(e=>e.stage==='compute'&&e.hash===id);
    assert.equal(entries.length,1,'missing graphics-queue compute group '+id);
    const {reports,framesListed,listedMsPerFrame}=entries[0];
    assert(reports===card.reports&&framesListed===card.frames&&listedMsPerFrame>0,'incomplete group '+id);
    return {id,file,sha256:digest,bytes:bytes.length,blake3Prefix:b3,vkd3dHash:fnv,
      loadedUtc:hits.map(s=>s.split(' ',1)[0]),reports,framesListed,listedMsPerFrame};
  });
  return {status,load,programs,pairListedMsPerFrame:round(programs[0].listedMsPerFrame+programs[1].listedMsPerFrame)};
}

function inputs(id,{req,arm,folder},pack){
  const {balance,zeroProduct,quadReuse,sharedHit,...settings}=req;
  assert.equal(balance,id);
  assert(req.sha256===profileEngine&&req.verified.engine===profileEngine&&req.verified.source===profileSource);
  assert(req.parkedFixture==='v457'&&req.slots.SARC0015==='v457');
  assert.equal(quadReuse,arm==='pad-25'?pack.receipt:undefined);
  assert.equal(sharedHit,arm==='pad-26'?pack.receipt:undefined);
  assert.equal(zeroProduct,['pad-25','pad-26'].includes(arm)?undefined:pack.receipt);
  const seed=json(join(folder,'seed-'+arm+'.json'));
  assert.deepEqual(seed,{slots:req.slots,digest:req.inputSha256,fullDigest:req.fullDigest});
  const {mode,...cache}=json(join(folder,'warm-'+arm+'.json'));
  assert.equal(mode,id);
  const {blake3Checked,blake3Proof,...inventory}=cache;
  assert.equal(cache.snapshotSha256,req.snapshotSha256);
  assert.equal(blake3Checked,false);
  assert.deepEqual(blake3Proof,priorAudit(read(join(folder,'warm-pad-3.json')),inventory));
  return {settings,cache};
}

async function sample(n,pack,pairs,first){
  const id='lmb-pad-'+n,where=location(id);
  const conditions=inputs(id,where,pack);
  if(first)assert.deepEqual(conditions,first.conditions,'different input or runtime settings');
  // metrics replays the closed minute including request validation, control
  // events, rejected capture overlap, RT owner intervals and memory coverage.
  const m=await metrics(String(n));
  const metricsRaw=read(join(dir,'metrics-'+n+'.json'));
  assert.deepEqual(m,JSON.parse(metricsRaw));
  const raw=read(join(where.run,'play.log.err')),log=raw.toString();
  assert.equal(sha(raw),m.logSHA256);
  const review=read(join(dir,'review-'+n+'.json'));
  assert.equal(sha(review),m.reviewSHA256);
  const {window:w,save}=JSON.parse(review);
  assert.equal(save,conditions.settings.fullDigest);
  assert(w.targetFps===60&&w.minLow1Fps===50&&w.low1Fps===m.tail.low1Fps);
  const gpuRaw=read(join(dir,'gpu-'+n+'.json'));
  const gpu=JSON.parse(gpuRaw);
  assert.deepEqual(gpu,{id,exe:profileEngine,logSHA256:m.logSHA256,reviewSHA256:m.reviewSHA256,
    labelSHA256:sha(read(join(import.meta.dirname,'lmb-pass-labels.json'))),
    window:m.window,...groups(log,m.window)});
  const evidence=selected(log,n,pack.folder,pairs,gpu);
  const snap=json(join(where.folder,'minute-'+where.arm+'.json'));
  const picture=join(where.frames,'frame-'+snap.frame+'.png');
  assert.equal(sha(read(picture)),snap.digest);
  const alignment={};
  if(first)for(const axis of ['x','y']){
    const ref=first.trial;
    const {files,action}=await compareFrames([ref.picture,ref.picture,picture],axis);
    assert.deepEqual(files.map(f=>f.sha256),[ref.pictureSHA256,ref.pictureSHA256,snap.digest]);
    const {direction,medianX4kPx,medianY4kPx,agree,matches,zones}=action;
    alignment[axis]={direction,medianPx:axis==='x'?medianX4kPx:medianY4kPx,agree,matches,zones};
  }
  const {frames,reports,firstReportUtc,lastReportUtc,missingMarks}=gpu.card;
  const trial={id,receipt:pack.receipt??null,...evidence,
    logSHA256:m.logSHA256,reviewSHA256:m.reviewSHA256,metricsSHA256:sha(metricsRaw),gpuSHA256:sha(gpuRaw),
    window:m.window,low1Fps:w.low1Fps,low1Count:w.low1Count,p99ms:w.p99ms,bothRatesMet:w.bothRatesMet,
    gpuReports:{frames,reports,firstReportUtc,lastReportUtc,missingMarks},
    graphicsMsPerFrame:gpu.queues.graphics.perFrame.total,rt:m.rt.coveringMinute,
    picture,pictureSHA256:snap.digest,alignmentTo21:first?alignment:null};
  return {trial,conditions};
}

export const report25=()=>pairReport(25);
export async function pairReport(num){
  assert(num===25||num===26);
  const ids=expectedIDs[num];
  const pack=num===25?quadPackage():(await import('./lmb-hit-pack.mjs')).hitPackage();
  const manifest=read(join(dir,'pack-'+num+'.json'));
  assert.equal(sha(manifest),pack.receipt);
  const {pairs}=JSON.parse(manifest);
  const first=await sample(21,{folder:variant},pairs);
  const controls=[first.trial];
  for(const [n,p] of [[22,zeroPackage],[23,boundPackage]]){
    controls.push((await sample(n,p(),pairs,first)).trial);
  }
  const {trial}=await sample(num,pack,pairs,first);
  const differences=controls.map(c=>({
    baseline:c.id,fps:round(trial.window.fps-c.window.fps),low1Fps:round(trial.low1Fps-c.low1Fps),
    listedMsPerFrame:Object.fromEntries(ids.map((id,i)=>[id,round(trial.programs[i].listedMsPerFrame-c.programs[i].listedMsPerFrame)])),
    pairListedMsPerFrame:round(trial.pairListedMsPerFrame-c.pairListedMsPerFrame)
  }));
  return {schema:1,scope:(num===25?'One quad':'One shared hit')+' trial against three earlier runs of the original pair. Signed differences are trial minus each control. FPS and slowest 1% use the full camera minute. GPU group times cover complete reports only and include profiling overhead. Matching hashes and groups support runtime participation, without per-lane or image-quality proof. Alignment uses a single pre-minute frame against 21. No causal performance estimate.',
    ...first.conditions,controls,trial,differences};
}
if(import.meta.main){
  const [op,arm='25',...extra]=process.argv.slice(2);
  assert(['25','26'].includes(arm));
  const ids=expectedIDs[arm];
  assert(!extra.length&&['write','verify'].includes(op));
  const result=await pairReport(+arm),path=join(dir,arm==='25'?'quad-25.json':'hit-26.json');
  if(op==='write')fresh(path,JSON.stringify(result,null,2)+'\n');
  assert.deepEqual(json(path),result);
  console.table([...result.controls,result.trial].map(t=>({id:t.id,fps:t.window.fps,low1:t.low1Fps,
    [ids[0].slice(0,4)]:t.programs[0].listedMsPerFrame,[ids[1].slice(0,4)]:t.programs[1].listedMsPerFrame,pair:t.pairListedMsPerFrame})));
  console.table(result.differences);
}
