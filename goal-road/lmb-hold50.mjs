// Offline only. Replay the decision after a pool slot has already been detached.
// Do not reassign a tile, alter the spare policy or synthesize missing events.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {decodeTiles} from './pilot-tile-log.mjs';

const MiB=1048576,heap=4*MiB,ceiling=192*MiB;
const root=join(base,'reports/vram'),lab=join(root,'lmb-hold50');
const pins=[
  [44,'lmb-quality44','8dfd99a12f764e73cb6548d1e87ab5febf3fb1e0ff30d153c2e74a7216f702d1',0],
  [49,'lmb-gap49','f038d2b2540d96935d263612c9bcf7e6cca4109d6985de7e54a4292f9899559b',2]
];
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const due=(h,x)=>x.frame-h.frame>=2&&x.finished>=h.started;

// The source logs a release for both the normal return and unrelated paths.
// Restrict these two replays to an adjacent, same-generation return + release.
function check(trace,target){
  assert(trace.available&&trace.wrapped===0&&uint(trace.missed)&&trace.missed<=2,'unsupported journal');
  const seen=new Set();
  let prior;
  for(const x of trace.events){
    assert.equal(x.seq,(prior?.seq??0)+1,'sequence');
    for(const k of ['frame','us','started','finished']){
      assert(uint(x[k])&&x[k]>=(prior?.[k]??0),'invalid or regressed '+k);
    }
    assert(x.finished<=x.started,'invalid completion');
    if(x.action==='release'){
      assert(x.bytes===heap&&uint(x.generation)&&x.generation>0,'expected fixed 4 MiB heap');
      assert(!seen.has(x.generation),'duplicate generation');
      assert(prior?.action==='returning'&&prior.generation===x.generation,'unpaired release');
      seen.add(x.generation);
    }
    prior=x;
  }
  assert(seen.has(target),'target release missing');
}

// A null pressure reading fails closed. The caller must choose an explicit
// counterfactual pressure function; the tile journal has no DXGI budget field.
export function simulate(trace,target,limit,pressure,{reserved=0,maxBytes=ceiling}={}){
  check(trace,target);
  assert(uint(limit)&&limit>0&&limit<=48&&uint(maxBytes)&&maxBytes<=ceiling,'unsafe capacity');
  assert(uint(reserved)&&reserved<=trace.missed&&reserved<=limit&&reserved*heap<=maxBytes,'invalid reserve');
  assert.equal(typeof pressure,'function');
  const waves=new Map(),drains=[],pending=[];
  let peak=0,admitted=0,capacityBypass=0,pressureBypass=0,unknownBypass=0,decision;
  for(const x of trace.events){
    // Both thresholds are monotone. Service before admission so a full
    // queue can use a newly eligible slot without displacing any other heap.
    let count=0;
    while(count<pending.length&&due(pending[count],x))count++;
    if(count){
      const freed=pending.splice(0,count);
      drains.push({firstObservedAt:x.seq,frame:x.frame,finished:x.finished,count,
        includesTarget:freed.some(h=>h.generation===target)});
    }
    if(x.action!=='release')continue;
    if(!waves.has(x.frame))waves.set(x.frame,{frame:x.frame,releases:0,admitted:0});
    const wave=waves.get(x.frame);
    wave.releases++;
    const occupiedBefore=pending.length+reserved;
    const blocked=pressure(x);
    let reason;
    if(blocked===true){pressureBypass++;reason='pressure';}
    else if(blocked!==false){unknownBypass++;reason='unknownBudget';}
    else if(occupiedBefore>=limit||occupiedBefore*heap+x.bytes>maxBytes){
      capacityBypass++;reason='capacity';
    }else{
      pending.push(x);admitted++;wave.admitted++;reason='admitted';
      peak=Math.max(peak,pending.length);
    }
    if(x.generation===target)decision={reason,occupiedBefore,ordinalInFrame:wave.releases};
  }
  const held=pending.some(x=>x.generation===target);
  return {limit,maxBytes,reserved,admitted,capacityBypass,pressureBypass,unknownBypass,
    peakObservedHeaps:peak,peakIncludingReserveMiB:(peak+reserved)*4,
    endObservedHeaps:pending.length,endIncludingReserveMiB:(pending.length+reserved)*4,
    target:{...decision,heldAtLastEvent:held},waves:[...waves.values()],drains};
}

function modelTrial([n,folder,digest,missed]){
  const id='lmb-pad-'+n,{run,req}=location(id);
  const proof=read(join(root,folder,'incident-'+n+'.json'));
  assert.equal(sha(proof),digest,'incident receipt changed');
  const receipt=JSON.parse(proof),{hashes,dred,firstError,exit}=receipt;
  assert.equal(receipt.id??receipt.trial,id);
  assert.equal(receipt.engine,req.sha256);
  assert.equal(receipt.run,run);
  assert(receipt.completed===false&&receipt.window===null&&exit.code===0x887a0005&&exit.signal===null);
  const raw=read(join(run,'play.log.err'));
  assert.equal(sha(raw),hashes.err??hashes['play.log.err'],'journal source changed');
  const text=raw.toString(),lines=text.split(/\r?\n/);
  const i=lines.findIndex(x=>x.includes('device removal: the submitting thread'));
  const j=lines.findIndex(x=>x.includes('Jjamppong removal DRED v1'));
  assert(firstError.line<=i&&i<j&&j+1===dred.line&&lines[j+1].includes('Jjamppong tile v2 start'));
  const [,start,finish]=/submissions started (\d+) finished (\d+)/.exec(lines[i]);
  const context={line:i+1,utc:lines[i].split(' ')[0],started:+start,finished:+finish,frame:null};
  const [,address,gen,size]=/page fault at GPU address (0x[\da-f]+); allocations it lies in: none; recently freed allocations it lay in: placed buffer heap CardTilesFixed gen=(\d+) bytes=(\d+) \(heap\)/.exec(lines[j]);
  const target=+gen;
  assert.equal(address,dred.address);
  assert.equal(target,dred.rt?.generation??dred.generation);
  assert.equal(+size,heap);
  const trace=decodeTiles(text),events=trace.events,last=events.at(-1);
  const {count,wrapped}=receipt.journal??receipt.tiles.journal;
  assert.deepEqual([events.length,trace.wrapped,trace.missed],[count,wrapped,missed]);
  const release=events.find(x=>x.action==='release'&&x.generation===target);
  assert.deepEqual(release,dred.rt?.release??receipt.tiles.release);
  // The reporter emits DRED and then dumps the journal. Require the tail to
  // precede removal by monotone host counters, not by the dump's UTC stamp.
  assert(last.started<context.started&&last.finished<=context.finished&&context.finished<=context.started);
  const releases=events.filter(x=>x.action==='release');
  const lineFor=x=>lines.findIndex(s=>s.includes('tile v2 rows=')&&s.includes('['+x.seq+', '+x.us+', '))+1;
  const releaseLine=lineFor(release),tailLine=lineFor(last);
  assert(releaseLine>j+1&&tailLine>=releaseLine);
  const budgetLine=lines.slice(0,firstError.line-1).findLastIndex(s=>s.includes('card memory summary '));
  const [,used,budget,aim]=/card_mb=(\d+) budget_mb=(\d+) target_mb=(\d+)/.exec(lines[budgetLine]);
  const runs=[8,24,48].map(limit=>{
    const open=simulate(trace,target,limit,()=>false);
    return {limit,open,
      ...(missed?{reserveAllMisses:simulate(trace,target,limit,()=>false,{reserved:missed})}:{}),
      pressureAtTarget:simulate(trace,target,limit,x=>x.generation===target),
      pressureThroughout:simulate(trace,target,limit,()=>true)};
  });
  return {id,run,engine:req.sha256,receiptSha256:digest,logSha256:sha(raw),firstError,
    dred:{line:j+1,utc:lines[j].split(' ')[0],address,generation:target,bytes:heap,partial:dred.partial},
    lastBudgetSummary:{line:budgetLine+1,utc:lines[budgetLine].split(' ')[0],usedMB:+used,budgetMB:+budget,targetMB:+aim},
    budgetAtRelease:null,context,releaseLine,release,tailLine,lastTileEvent:last,
    targetChecks:{earliestFrame:release.frame+2,requiredFinished:release.started,
      tailFrameDelta:last.frame-release.frame,tailUsDelta:last.us-release.us,
      tailFinishedMinusRequired:last.finished-release.started,
      contextFinishedMinusRequired:context.finished-release.started,
      heldAtDeviceRemoval:null},
    journal:{count,wrapped,missed,observedReleases:releases.length,
      possibleReleaseCount:[releases.length,releases.length+missed],
      maxUnobservedReleaseMiB:4*missed,complete:!missed},
    runs};
}

export function model(){
  return {model:'lmb-hold50-v1',offline:true,
    policy:{fixedHeapMiB:4,hardLimitHeaps:48,hardLimitMiB:192,minPresents:2,
      finishedAtLeast:'started at original release',saturation:'bypass incoming only'},
    assumptions:[
      'Every observed release follows a return for that generation. Treat these as detached heaps. No remapping, spare reuse changes or new synchronization.',
      'Service before each observed tile event using both counters. Drains show the first sampled eligibility, not the actual time that a runtime would drain.',
      'Open assumes no pressure. A stale budget summary does not establish headroom at release. Pressure scenarios block new admissions only.',
      'The reserve stress case charges one full slot per missed record throughout. Missing actions, ordering, competing releases and pressure are unknown. No rows are imputed.',
      'Only observed headroom costs are modeled. Missed records may affect eligibility timing. Clock deltas are between CPU journal rows, not time to the fault.',
      'The last tile sample precedes the removal context by host counters. The journal was dumped after DRED. Presents at removal and actual GPU execution are unknown.',
      'A DRED address in a recently freed allocation does not prove causality, fault prevention, fence safety, performance or visual equivalence.'
    ],trials:pins.map(modelTrial)};
}
if(import.meta.main){
  const [mode,...extra]=process.argv.slice(2);
  assert(!extra.length&&['write','verify'].includes(mode),'expected write or verify');
  const result=model(),file=join(lab,'model.json'),body=Buffer.from(JSON.stringify(result,null,2)+'\n');
  if(mode==='write'){
    if(!existsSync(lab))mkdirSync(join(pathCheck(root),'lmb-hold50'));
    if(!existsSync(file))fresh(file,body);
  }
  assert(read(file).equals(body),'model differs');
  console.log(JSON.stringify({mode,sha:sha(body),trials:result.trials.map(t=>({
    id:t.id,journal:t.journal,checks:t.targetChecks,open:t.runs.map(({open:r})=>({
      limit:r.limit,peakMiB:r.peakIncludingReserveMiB,bypassed:r.capacityBypass,target:r.target}))}))}));
}
