// Offline replay of the first RT allocation burst, not a performance simulation.
// Restrict the model to complete journals where allocation precedes every return.
// No GPU addresses are inferred from offsets in the backing heap.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {checkInputs,fiveSettings} from './lmb-quality44-review.mjs';
import {reference} from './lmb-reflection-review.mjs';
import {snapshot} from './lmb-qobserve-review.mjs';
import {fromLog} from './lmb-preset-evidence.mjs';
import {decodeTiles} from './pilot-tile-log.mjs';
import {inspect} from './lmb-pace-audit.mjs';

const MiB=1048576, id='lmb-pad-44', lab=join(base,'reports/vram/lmb-quality44');
const key=x=>[x.generation,x.slot,x.offset,x.bytes].join('/');
const span=a=>[Math.min(...a),Math.max(...a)];
const sum=a=>a.reduce((s,x)=>s+x.bytes,0);

export function replay(trace,mb,target){
 assert(trace.available && !trace.missed && !trace.wrapped,'incomplete journal');
 assert([4,8,16,32,64,128].includes(mb));
 const heaps=[],pieces=new Map(),generations=new Map(),targetHeaps=new Set();
 const capacity=mb*MiB,observed=[],expected=[],empty=[];
 let returning=false,available=0,takes=0,returns=0;
 for (const x of trace.events){
  if(x.action==='release'){observed.push(x.generation);continue}
  if(x.action==='take'){
   assert(!returning,'fragmented trace needs a full free-list replay');
   assert(x.bytes<=4*MiB && !pieces.has(key(x)),'unsupported or duplicate tile');
   // heaps.rs picks the fullest eligible heap, breaking ties by slot.
   let best;
   for(const h of heaps)if(h.free>=x.bytes && (!best||h.free<best.free))best=h;
   if(!best){
    best={slot:heaps.length,free:capacity,first:x.generation,retired:false};
    heaps.push(best);
   }
   if(mb===4){
    assert.equal(x.slot,best.slot,'control slot');
    assert.equal(x.offset,capacity-best.free,'control offset');
    assert.equal(x.generation,best.first,'control heap generation');
    assert((generations.get(x.generation)??best)===best,'repeated generation');
    generations.set(x.generation,best);
   }
   best.free-=x.bytes;
   if(x.generation===target)targetHeaps.add(best);
   pieces.set(key(x),best); takes++;
  }else if(x.action==='returning'){
   returning=true;
   const h=pieces.get(key(x));
   assert(h && !h.retired,'unmatched return');
   h.free+=x.bytes; assert(h.free<=capacity);
   pieces.delete(key(x)); returns++;
   if(h.free===capacity){
    empty.push(h.slot);
    if(available){h.retired=true;expected.push(h.first)}
    else available++;
   }
  }
 }
 assert(targetHeaps.size>0 && returns>0);
 if(mb===4)assert.deepEqual(expected,observed,'control releases');
 const inUse=heaps.reduce((s,h)=>s+capacity-h.free,0);
 const kept=(heaps.length-expected.length)*mb;
 return {heapMiB:mb,created:heaps.length,peakCapacityMiB:heaps.length*mb,
   becameEmpty:empty.length,released:expected.length,remainingCapacityMiB:kept,
   liveMiB:inUse/MiB,freeInKeptMiB:kept-inUse/MiB,
   targetPlacement:[...targetHeaps].map(h=>({slot:h.slot,released:h.retired,remainingLiveMiB:(capacity-h.free)/MiB})),
   takes,returns};
}

export function lifetime(trace,generation){
 const events=trace.events;
 assert(trace.available && !trace.wrapped && !trace.missed);
 const rows=events.filter(e=>e.generation===generation),pieces=new Map();
 const markers=events.filter(x=>x.action==='nullSent');
 const ops=['take','mapPlan','idle','idleNull','returning'];
 for(const r of rows){
  if(r.action==='release')continue;
  const k=key(r);
  if(!pieces.has(k))pieces.set(k,[]);
  pieces.get(k).push(r);
 }
 const release=rows.at(-1);
 assert(release && release.action==='release' && rows.filter(x=>x.action==='release').length===1);
 const ages=[],delays=[],diffs=[],markerSeq=new Set(),chunks=[];
 let next=0,buffer;
 for(const group of [...pieces.values()].sort((a,b)=>a[0].offset-b[0].offset)){
  assert.deepEqual(group.map(x=>x.action),ops,'unexpected lifecycle');
  const [take,map,idle,plan,ret]=group;
  assert.equal(take.offset,next);next+=take.bytes;
  buffer??=take.buffer;chunks.push(take.chunk);
  assert([take,map,idle,plan].every(x=>x.kind==='structures' && x.buffer===buffer && x.chunk===take.chunk));
  const sent=markers.find(x=>x.seq>plan.seq);
  assert(sent && sent.started===plan.started && sent.seq<ret.seq && sent.us>=plan.us && ret.us>=sent.us);
  ages.push(plan.us-idle.us);delays.push(ret.us-sent.us);
  diffs.push(ret.finished-sent.started);markerSeq.add(sent.seq);
 }
 assert(next===release.bytes && new Set(chunks).size===chunks.length && chunks.every((x,i)=>x===chunks[0]+i));
 const frameByOp=Object.fromEntries(ops.map(op=>[op,span(rows.filter(x=>x.action===op).map(x=>x.frame))]));
 const conflicts=events.filter(x=>x.action==='refitConflict');
 return {generation,buffer,chunkRange:span(chunks),pieces:pieces.size,frameByOp,release,
  idleUntilPlanUs:span(ages),nullSentToReturnUs:span(delays),finishedMinusSentStarted:span(diffs),
  nullMarkers:markers.filter(x=>markerSeq.has(x.seq)),refitConflictCount:conflicts.length,
  refitConflictStartsInRange:conflicts.filter(x=>x.buffer===buffer && chunks.includes(x.chunk)).length};
}

export async function incident(){
 const {run,req,folder,arm,file}=location(id);
 const {prior,controlLog}=await reference();
 const controlRows=snapshot(controlLog,fromLog(controlLog));
 const load=name=>read(join(run,name));
 const seed=JSON.parse(read(join(folder,'seed-'+arm+'.json')));
 const warm=JSON.parse(read(join(folder,'warm-'+arm+'.json')));
 const pins=checkInputs(prior,{req,seed,warm});
 const err=load('play.log.err'),raw=load('play.log'),mem=read(join(lab,'memory-44.ndjson'));
 const hashes={...pins,err:sha(err),log:sha(raw),memory:sha(mem),exit:sha(load('exit.json')),
   frames:sha(load('frametimes.us')),checks:sha(read(file))};
 assert.equal(hashes.err,'66c06f2027a4e2a18fbfda35248dee28110ee90bd92fed475ff48cf6a073cb5a');
 assert.equal(hashes.log,'c120e76ad3bad9bcbb6f2e34862b3d31ab1160acb8426a4750f8358a9cbb7601');
 assert.equal(hashes.memory,'4b935475be599ae3981d5da99b3f59ddfbe0e71d8b256844808850e29a4c1686');
 assert.equal(hashes.exit,'ec0e54748dd25c3c57fef23cd4a4e7db310269d13710f07a324337fc2e1db976');
 assert.equal(sha(load('request.json')),pins.request);
 const exit=JSON.parse(load('exit.json'));
 assert(exit.code===0x887a0005 && exit.signal===null);
 const log=err.toString(),lines=log.split(/\r?\n/);
 const quality=fiveSettings(controlLog,raw.toString());
 assert.match(log,/Jjamppong LMB buffer v1 requested=3 actual=3 width=3840 height=2160 fg=0/);
 assert.match(log,/Jjamppong FSR dispatch render_w=2560 render_h=1440 output_w=3840 output_h=2160/);
 assert.match(log,/QA released seq=1 frame=\d+ interrupted=false/);
 assert(!log.includes('QA started seq=7')&&!existsSync(join(folder,'minute-'+arm+'.json')));
 const index=lines.findIndex(l=>l.includes('Jjamppong removal DRED v1'));
 const first=lines.findIndex(l=>l.includes('0x887A0005'));
 assert(index>first && first>=0);
 const [,address,generation,size]=/page fault at GPU address (0x[\da-f]+); allocations it lies in: none; recently freed allocations it lay in: placed buffer heap CardTilesFixed gen=(\d+) bytes=(\d+) \(heap\)/.exec(lines[index]);
 const partial=[...lines[index].matchAll(/a list stopped at command ([1-9]\d*) of (\d+) \(op (\d+) (\w+)\)/g)].map(m=>m.slice(1));
 const trace=decodeTiles(log);
 const {journal,counts,returns}=inspect(trace);
 const rt=lifetime(trace,Number(generation));
 assert.equal(rt.release.bytes,Number(size));
 const same=trace.events.filter(x=>x.frame===rt.release.frame);
 const back=same.filter(x=>x.action==='returning'),freed=same.filter(x=>x.action==='release');
 const experiments=[4,8,16,32,64,128].map(mb=>replay(trace,mb,Number(generation)));
 const samples=mem.toString().trim().split(/\r?\n/).map(s=>JSON.parse(s));
 assert(samples.every((s,i)=>s.package==='play-lmb-triple' && s.birthUtc===samples[0].birthUtc && s.sample===i && s.dedicatedBytes>=0));
 const last=samples.at(-1);
 return {trial:id,run,engine:req.sha256,hashes,completed:false,window:null,exit,
   quality:quality.filter((q,i)=>q.after.label!==controlRows[i].after.label).map(({key,before,after})=>({key,before:before.label,after:after.label})),
   firstError:{line:first+1,utc:lines[first].split(' ')[0],code:'0x887A0005'},
   dred:{line:index+1,address,partial,rt},journal,counts,returns,
   burst:{frame:rt.release.frame,returns:back.length,returnedBytes:sum(back),release:freed.length,releasedBytes:sum(freed),
     firstToLastReturnUs:back.at(-1).us-back[0].us},
   process:{samples:samples.length,peakDedicatedBytes:Math.max(...samples.map(s=>s.dedicatedBytes)),
     endUtc:last.endUtc,lastDedicatedBytes:last.dedicatedBytes,lastGpu3dPct:last.gpu3dPercent,lastSystemCommitRemainingBytes:last.systemCommitRemainingBytes},
   experiments,limits:[
    'No completed minute or visual comparison. The last process counters precede device removal and do not measure the OS memory budget.',
    'CPU submission counters and DRED breadcrumbs do not identify a faulting shader or prove fence safety.',
    'Only fixed RT tiles, one spare heap, original allocation order and original unmaps. No simulated GPU execution, mixed LMB pool, residency or driver timing.'
   ]};
}
if(import.meta.main){
 const [mode,...extra]=process.argv.slice(2);
 assert(!extra.length && ['write','verify'].includes(mode));
 const proof=await incident();
 const path=join(lab,'incident-44.json');
 const bytes=Buffer.from(JSON.stringify(proof,null,2)+'\n');
 if(mode==='write')fresh(path,bytes);
 assert(read(path).equals(bytes),'incident differs');
 console.log({mode,sha:sha(bytes),trial:proof.trial,exit:proof.exit,changes:proof.quality.length,burst:proof.burst,window:proof.window});
}

