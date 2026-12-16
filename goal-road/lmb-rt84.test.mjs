// Generated in memory. No file access, game inputs, or recorded player data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWater} from './water-log.mjs';
import {auditRt} from './lmb-rt84.mjs';

const utc=ms=>new Date(Date.UTC(2025,0,1)+ms).toISOString().replace('Z','000Z');
const warningHash='0123456789abcdef';
const shadowHash='fedcba9876543210';
const times='40000\n'.repeat(2501);
function fixture({shift=0,warning=true,overlap=false}={}){
  const records=[];
  const add=(ms,source,message,level='INFO')=>records.push([ms,utc(ms)+'  '+level+' '+source+': '+message]);
  const rt='larp_gpu::rt';
  add(0,rt,"host ray tracing: the device's ray-tracing tier tier=1.1");
  add(1,rt,"host ray tracing: on, the triangles' positions are copied into a pool mb=512");
  add(2000,'larp_gpu::water_report','Jjamppong water batch v1 at=50 keys=0 dropped=0');
  if(warning)add(3000,rt,'host ray tracing: a dispatch over structures nothing has built is dropped '+
    '(LARP_DROP_UNBUILT_RT=0 runs it) hash="'+warningHash+'" title=0x12340000 '+
    'why="a top level in the title\'s structure memory not built yet"','WARN');
  for(const [ms,skipped] of [[5000,3],[15000,0],[25000,1]]){
    add(ms,'larp_gpu::shadow_report','Jjamppong shadow commands shader='+shadowHash+
      ' family=local host=24 empty=0 skipped='+skipped+' direct=0 indirect=24 fallback=0 lean=0 unbuilt=0');
  }
  const armed=452+shift;
  for(const [name,offset] of [['armed',0],['begin',50],['right',550],['right_end',560],
      ['left',925],['left_end',935],['done',1600]]){
    const frame=armed+offset;
    add((frame-1)*40,'larp_hle::modules::gameinput::bench',
      'Jjamppong camera minute v1 event="'+name+'" frame='+frame+' elapsed_ms='+offset*40);
  }
  for(let k=0;k<=10;k++){
    const through=2+k*250,ms=(through-1)*40;
    const rejected=k===0?0:k===1?2:overlap&&k>=4?8:5;
    add(ms-1,rt,'Jjamppong RT owner v1 mode=Guard reads='+k*100+' changed='+k+
      ' foreign='+rejected+' conflict=0 wrong=0 rejected='+rejected);
    if(!k)continue;
    const drops=k===1?11:overlap&&k===4?7:0;
    add(ms,'larp_gpu::water_interval','Jjamppong water interval v1 through='+through+
      ' elapsed_us=10000000 frames=250 max_us=40000 over100=0 timed=true present_us=100 gpu_wait_us=2 pso_wait_us=0'+
      ' rt_valid=true builds=25 updates=200 tops=250 rehydrates=0 copies=8 refused=0 site_drops='+drops+
      ' memory_valid=true budget_frame='+through+' used=1024 budget=4096');
  }
  return records.sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join('\n')+'\n';
}

const log=fixture();
function change(from,to){
  const edited=log.replace(from,to);
  assert.notEqual(log,edited,'mutation must apply');
  return edited;
}

test('inclusive 60s minute. The preceding and following complete reports are outside the minute',()=>{
  assert.equal(parseWater(log).intervalRows,10);
  const result=auditRt(log,times);
  assert.equal(result.first,503);
  assert.equal(result.last,2002);
  assert.deepEqual(result.rows.map(x=>x.through),Array.from({length:10},(_,i)=>252+250*i));
  assert.deepEqual(result.rows.map(x=>x.phase),['before','before',...Array(6).fill('overlap'),'after','after']);
  assert.deepEqual(result.rows.map(x=>x.ownerRejected),[2,3,0,0,0,0,0,0,0,0]);
  assert.deepEqual(result.rows.map(x=>x.siteDrops),[11,0,0,0,0,0,0,0,0,0]);
  assert.deepEqual(result.warnings.map(x=>[x.hash,x.utc]),[[warningHash,utc(3000)]]);
  assert.deepEqual(result.shadows.map(x=>[x.hash,x.skipped,x.utc]),[[shadowHash,3,utc(5000)],[shadowHash,1,utc(25000)]]);
});

test('first and last partial windows remain entire rows, including a one-frame overlap',()=>{
  const r=auditRt(fixture({shift:1}),times);
  assert.deepEqual([r.first,r.last],[504,2003]);
  assert.deepEqual(r.rows.filter(x=>x.phase==='overlap').map(x=>x.through),[752,1002,1252,1502,1752,2002,2252]);
});

test('overlapping drops remain distinct and owner rejection is a delta',()=>{
  const r=auditRt(fixture({overlap:true,warning:false}),times);
  assert.deepEqual(r.warnings,[]);
  const row=r.rows.find(x=>x.through===1002);
  assert.deepEqual([row.phase,row.siteDrops,row.ownerRejected],['overlap',7,3]);
  assert.equal(r.rows.find(x=>x.through===1252).ownerRejected,0);
  assert.deepEqual(r.totals.overlap,{reports:6,siteDrops:7,ownerRejected:3,refused:0});
  assert.equal(r.performanceVerdict,null);
});

test('unrelated diagnostics and Windows newlines do not add observations',()=>{
  const extra=utc(0)+'  WARN example::worker: a command skipped=900 hash="1234567890abcdef"\n';
  const changed=auditRt((extra+log).replaceAll('\n','\r\n'),times.replaceAll('\n','\r\n'));
  const ref=auditRt(log,times);
  for(const key of ['rows','warnings','shadows'])assert.deepEqual(changed[key],ref[key]);
});

test('mismatched wall clock between Present and camera data',()=>{
  const shifted=log.replace(/^\S+(?= .*Jjamppong camera minute)/gm,t=>utc(Date.parse(t)-Date.parse(utc(0))+1000));
  assert.throws(()=>auditRt(shifted,times),/report and camera clocks disagree/);
});
test('unobserved post-window counts are unknown, including an unreported tail',()=>{
  const r=auditRt(fixture({shift:1}).replace(/^.*(?:reads=1000 |through=2502 ).*\n/gm,''),times);
  assert.deepEqual(r.totals.after,{reports:0,siteDrops:null,ownerRejected:null,refused:null});
  assert.equal(r.unreportedTail,250);
});

for(const [label,from,to] of [
  ['duplicate warning hash',/^.*WARN .*dropped .*\n/m,'$&$&'],
  ['non-hex warning hash',warningHash,'bad-hash'],
  ['invalid warning severity','WARN larp_gpu::rt:','INFO larp_gpu::rt:'],
  ['invalid shadow header','INFO larp_gpu::shadow_report:','WARN larp_gpu::shadow_report:'],
  ['invalid owner header','INFO larp_gpu::rt: Jjamppong RT owner','WARN larp_gpu::rt: Jjamppong RT owner'],
  ['malformed shadow count','skipped=3','skipped=-3'],
  ['unpaired owner snapshot',/^.*RT owner v1 .*reads=300 .*\n/m,''],
  ['missing startup snapshot',/^.*RT owner v1 .*reads=0 .*\n/m,''],
  ['inconsistent owner rejection','rejected=2','rejected=1'],
  ['reset owner reads','reads=400 ','reads=299 '],
  ['counter increases faster than reads','reads=200 ','reads=101 '],
  ['water counter gap','through=1252 ','through=1253 '],
  ['malformed water header','INFO larp_gpu::water_interval:','WARN larp_gpu::water_interval:'],
  ['incomplete camera sequence',/^.*event="left_end".*\n/m,''],
  ['missing final measured reports',/^.*(?:reads=800 |through=2002 )[\s\S]*/m,''],
  ['interrupted camera','event="left"', 'event="left" interrupted=true'],
  ['fault receipt','the triangles', 'GPU page fault the triangles'],
  ['wrong report clock',utc(10040-1),utc(10040-701)],
  ['RT turned off','host ray tracing: on,','host ray tracing: off,'],
]){
  test('rejects '+label,()=>{
    const altered=change(from,to);
    assert.throws(()=>auditRt(altered,times));
  });
}

test('rejects a reset even if all seven RT counters fall to zero',()=>{
  const altered=change(/rt_valid=true builds=25 .*?site_drops=11/,
    'rt_valid=false builds=0 updates=0 tops=0 rehydrates=0 copies=0 refused=0 site_drops=0');
  assert.throws(()=>auditRt(altered,times));
});

test('rejects incomplete lines, truncated interval data and conflicting timing totals',()=>{
  assert.throws(()=>auditRt(log.trimEnd(),times));
  for(const bad of [times.trimEnd(), '40000\n'.repeat(2000), times.replace('40000\n','oops\n'),
      times.replace('40000\n40000\n','40000\n40001\n')]){
    assert.throws(()=>auditRt(log,bad));
  }
});
