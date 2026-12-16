// Offline correlation only. No game launch, compilation, cache extraction or file writes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {openSync,readSync,closeSync} from 'node:fs';
import {join} from 'node:path';
import {base,pathCheck,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {blake3} from './remat-cache.mjs';

const id='2026-12-15T12-36-49-240Z-4k30-vram2-control';
const shot='2026-12-15T12:57:09.250Z';
const shader='1aa247ed3653b616';
const dxil=shader+'.compute.dxil';
const selected='variants/cone/'+dxil;
const folder='reports/vram/lmb-water-31/';
const logSha='aa9798c2e127668826ada758db91b8940e37ced6b6f0082585ec3d8ce0b3ccd7';
const files={
  'play.log.err':logSha,
  'frametimes.us':'37f038732faa308c89dc9355c0d142a9a6ed7d3e2e988d2ed64c0f15524755bc',
  'request.json':'6c1f2b663ff04224b194c580214717710fc3b57f1e25bfa2011651c32a430ae9',
  'exit.json':'fab25454b9c0ea669641d56febac0f034de4088878eb65fa4b996f174d8dea6b'
};
function checked(path,digest){
  const bytes=read(join(base,path));
  assert.equal(sha(bytes),digest,path);
  return bytes;
}
function utcUs(utc){
  const match=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\.(\d{3}|\d{6})Z$/.exec(utc);
  assert(match,'expected a UTC timestamp with 3 or 6 decimal places');
  const time=Date.parse(match[1]+'Z')*1000+Number(match[2].padEnd(6,'0'));
  assert(Number.isSafeInteger(time));
  return time;
}

export function hitchOffset(utc,dtMs,appshot=shot){
  assert(Number.isFinite(dtMs)&&dtMs>0);
  const end=utcUs(utc)-utcUs(appshot);
  return {loggedEndOffsetMs:end/1000,estimatedStartOffsetMs:(end-Math.round(dtMs*1000))/1000};
}

// The path is checked against a constant before opening any files. The
// historical log identifies the binary by a 64-bit prefix, not a full hash.
export function registration(lines,bytes){
  const matches=lines.map((line,i)=>({line,i})).filter(x=>x.line.includes('larp_gpu::shader_replace:')&&x.line.includes(shader));
  assert.equal(matches.length,1,'expected a single shader registration');
  const {line,i}=matches[0];
  const rec=/^(\S+Z) +INFO larp_gpu::shader_replace: shader replaced hash="([0-9a-f]{16})" stage="compute" file=(.+?) size=(\d+) blake3=([0-9a-f]{16}) vkd3d_hash=([0-9a-f]{16}) digest="kept" /.exec(line);
  assert(rec&&rec[2]===shader&&rec[3]===join(base,selected),'unexpected shader registration');
  assert.equal(Number(rec[4]),bytes.length);
  assert.equal(rec[5],blake3(bytes).toString('hex').slice(0,16));
  return {line:i+1,utc:rec[1],path:selected,size:bytes.length,blake3Prefix:rec[5]};
}

// Hash the two large streams in bounded chunks. Only the single original
// container is retained, including a check of its framing and DXBC header.
function input(path,pin,{containerOffset:offset,containerBytes:size,containerBlake3}){
  const data=Buffer.alloc(4+size),h=createHash('sha256'),block=Buffer.alloc(1024*1024);
  const fd=openSync(pathCheck(join(base,path),false),'r');
  try{
    let at=0,n;
    while((n=readSync(fd,block,0,block.length,null))>0){
      h.update(block.subarray(0,n));
      const begin=Math.max(at,offset-4),end=Math.min(at+n,offset+size);
      if(begin<end)block.copy(data,begin-offset+4,begin-at,end-at);
      at+=n;
    }
  }finally{closeSync(fd)}
  assert.equal(h.digest('hex'),pin,path);
  assert.equal(data.readUInt32LE(0),size);
  assert.equal(data.toString('ascii',4,8),'DXBC');
  assert.equal(data.readUInt32LE(4+24),size);
  assert.equal(blake3(data.subarray(4)).toString('hex'),containerBlake3);
  return data.subarray(4);
}

function timeline(lines,dock,exit,load){
  const mark=i=>({line:i+1,utc:lines[i].split(' ')[0]});
  const start=mark(0),last=mark(lines.findLastIndex(x=>/^\d{4}-/.test(x)));
  const layout=lines.findIndex(x=>x.includes('water reflections: temporal resolve traced=(1920, 1080) written=(3840, 2160) full_record=false split_grid=false'));
  assert(layout>0);
  const firstLayout=mark(layout);
  const {leftLine,rightLine}=dock.bands.before.end;
  const left=mark(leftLine-1),right=mark(rightLine-1);
  for(const {line} of [left,right])assert(lines[line-1].includes('larp_gpu::host: times between presents over '));
  const {line,endUtc,dtMs,gpuWaitMs,approxStartOffsetMs}=dock.hitches.first;
  assert.equal(mark(line-1).utc,endUtc);
  const hitch=lines[line-1].match(/larp_gpu::host: hitch: frame interval exceeded threshold dt_ms=([\d.]+) .*?gpu_wait_ms=([\d.]+) /);
  assert(hitch&&Number(hitch[1])===dtMs&&Number(hitch[2])===gpuWaitMs);
  const delta=hitchOffset(endUtc,dtMs);
  assert.equal(Math.round(delta.estimatedStartOffsetMs),approxStartOffsetMs);
  const times=[start.utc,load.utc,firstLayout.utc,left.utc,shot,endUtc,right.utc,last.utc,exit.at].map(utcUs);
  assert(times.every((v,i)=>!i||times[i-1]<v),'appshot outside this run or misplaced event');
  assert.equal(exit.code,0);
  return {start,firstLayout,appshotUtc:shot,bracketingPresentReports:[left,right],
    last,exitUtc:exit.at,registrationBeforeShotMs:(utcUs(shot)-utcUs(load.utc))/1000,
    layoutBeforeShotMs:(utcUs(shot)-utcUs(firstLayout.utc))/1000,
    firstNearbyHitch:{line,endUtc,dtMs,gpuWaitMs,...delta},
    timingNote:'12:36 is startup and registration. 12:48 is a layout observation in the same session. The ~147 ms offset estimates hitch onset. Its end was logged ~541 ms after the appshot.'};
}

export function incidentEvidence(){
  const prior=JSON.parse(checked('reports/vram/checked/dock-incident.json','fee154c92d0e20c8dfe3cb189c3596a94d79976927bc40c6e7b22a7a86b06033'));
  assert.equal(prior.id,id);assert.equal(prior.time,shot);
  const proof=JSON.parse(checked(folder+'proof.json','e85903081767d2da043f095a66836328348163ae684ca60b1ae49657724a44bc'));
  const {row}=JSON.parse(checked(folder+'compiled.json','112f3e6c7cdc296bbe99deb040e0548604d5cfcf6e2eb28f3d13e46d9a2b1f9d'));
  assert.equal(proof.shader,shader);assert.equal(row.bin,dxil);
  const session=Object.fromEntries(Object.entries(files).map(([name,digest])=>[name,checked('play-vram2/logs/'+id+'/'+name,digest)]));
  for(const [name,{bytes,sha256}] of Object.entries(prior.snapshot))
    assert.equal(sha(session[name].subarray(0,bytes)),sha256,'mismatched partial incident snapshot');
  const request=JSON.parse(session['request.json']);
  assert(request.balance==='vram2-control'&&request.rt==='hardware'&&request.fg===false&&request.memory.LARP_UPSCALER==='off');
  assert.deepEqual(request.output,[3840,2160]);
  const lines=session['play.log.err'].toString().split(/\r?\n/);
  const physical=checked(selected,row.before.hash);
  assert(physical.equals(read(join(base,folder,'before',dxil))));
  assert(!physical.equals(checked(folder+'after/'+dxil,row.after.hash)));
  assert(checked('bench-vram2/'+proof.sources.file,proof.sources.sha256).equals(read(join(base,folder,'before',row.name))));
  const load=registration(lines,physical);
  const time=timeline(lines,prior,JSON.parse(session['exit.json']),load);
  const controls=proof.observations.map(({run,logSha256})=>{
    const control=checked('play-lmb/logs/'+run+'/play.log.err',logSha256);
    return {run,...registration(control.toString().split(/\r?\n/),physical)};
  });
  const p=proof.primary;
  const incidentCache='play-vram2/tests/control/cache/pipelines/created-shaders.bin';
  const incidentCacheSha256='a999297e215b09d046bb490a782bfc9a8fc30e454f28920775a921942d9701e2';
  assert(input(incidentCache,incidentCacheSha256,p).equals(input(p.cache,p.cacheSha256,p)));
  const directRecords=lines.filter(x=>x.includes('Jjamppong water direct v1')&&x.includes(shader)).length;
  return {schema:1,id,shader,filesSha256:files,verifiedSnapshotPrefixes:Object.keys(prior.snapshot),time,
    replacement:{load,controls,physicalSha256:sha(physical),physicalBlake3:blake3(physical).toString('hex'),
      equalsBefore:true,equalsAfter:false,matchedSourceSha256:proof.sources.sha256},
    originalInput:{incidentCache,incidentCacheSha256,referenceCache:p.cache,referenceCacheSha256:p.cacheSha256,
      containerBlake3:p.containerBlake3,offset:p.containerOffset,bytes:p.containerBytes,identical:true},
    directRecords,overlap:'Same session and registered replacement path, size and BLAKE3 prefix. Original cached input bytes also match trial 21.',
    limits:'Registration does not establish that this shader dispatched or contributed to any water pixel in the appshot. No per-pixel readback, light masks, exact GPU frame, or causal link to the defect or hitch. Full file hashes describe the retained files.'};
}
if(import.meta.main){
  const [op,...extra]=process.argv.slice(2);
  assert(!extra.length&&[undefined,'verify'].includes(op));
  const result=incidentEvidence();
  if(op==='verify')assert.deepEqual(JSON.parse(read(join(base,folder,'incident.json'))),result);
  console.log(JSON.stringify(result,null,2));
}
