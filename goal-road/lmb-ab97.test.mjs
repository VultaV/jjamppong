import test from 'node:test';
import assert from 'node:assert/strict';
import {targets,decodePair,decodeHost,checkTotals,summary} from './lmb-ab97.mjs';

const stamp=(i,frac='900000')=>'2026-01-01T00:00:'+String(5*i).padStart(2,'0')+'.'+frac+'Z';
const fixture=(start=0,second=(start+2)%8,lengths=[131,131,131,130,130,130,130,131,131,130,130])=>{
  const lines=[],p=[start,second],rows=lengths.map((frames,i)=>{
    const entries=targets.map((h,j)=>{
      let a=0;
      for(let k=0;k<frames;k++)if('ABBABAAB'[p[j]++%8]==='A')a++;
      const b=frames-a,ta=a*(j?900:1100),tb=b*(j?950:1050);
      lines.push(stamp(i+1,'10000'+j)+'  INFO larp_gpu::shadow_report: Jjamppong shadow commands shader='+h+
        ' family=local host='+frames+' empty=0 skipped=0 direct=0 indirect='+frames+' fallback=0 lean=0 unbuilt=0');
      lines.push(stamp(i+1,'20000'+j)+'  INFO larp_gpu::jjam_ab: Jjamppong GPU pair97 v1 hash='+h+
        ' queue=graphics frames='+frames+' hz=1000000 a_count='+a+' a_ticks='+ta+' b_count='+b+' b_ticks='+tb);
      return {key:'compute.'+h,ticks:ta+tb};
    });
    return {end:stamp(i+1),frames,graphics:{at:stamp(i+1,'300000'),hz:1000000,entries},
      compute:{kinds:0,stretches:0,total:0,entries:[]}};
  });
  return {lines,rows,precedingEnd:stamp(0)};
};
const run=f=>checkTotals(f.lines.join('\r\n'),f);
function reject(change,re){
  const f=fixture();
  change(f);
  assert.throws(()=>run(f),re);
}

for(let k=0;k<8;k++)test('independent continuous PSO counters from rotation '+k,()=>{
  const f=fixture(k),r=run(f),s=summary(r);
  assert.equal(r.intervals,11);
  assert.equal(r.frames,1435);
  assert(r.sharedStarts.includes(k));
  assert.deepEqual(s.map(x=>x.shader),targets);
  assert.deepEqual(s.map(x=>x.hostIndirect),[1435,1435]);
  assert.deepEqual(s.map(x=>x.aCount+x.bCount),[1435,1435]);
  assert.deepEqual(s.map(x=>x.aMsPerStretch),[1.1,0.9]);
  assert.deepEqual(s.map(x=>x.bMsPerStretch),[1.05,0.95]);
  assert.equal(s[0].intervals.b_shorter,11);
  assert.equal(s[1].intervals.b_longer,11);
  assert(r.programs.every(x=>x.performanceVerdict===null&&!x.autoAdopt&&x.proof.length===11));
});
test('only enclosed complete reports count including pre-window and tail exclusions',()=>{
  const f=fixture();
  const reference=run(f);
  f.lines.unshift(...f.lines.slice(0,4).map(s=>s.replace(/^\S+Z/,f.precedingEnd)));
  f.lines.push(...f.lines.slice(0,4).map(s=>s.replace(/^\S+Z/,stamp(11,'900001'))));
  assert.deepEqual(run(f),reference);
});
test('a fixed difference between independent counters is checked, not assumed',()=>{
  const r=run(fixture(1,1));
  assert.deepEqual(r.sharedStarts,[]);
  assert(r.programs.every(p=>p.possibleStarts.includes(1)));
});
test('exact schemas and safe integers for both hashes',()=>{
  const [a,b]=fixture().lines;
  for(const [s,t] of [['family=local','family=other'],['indirect=131','indirect=9007199254740992'],
    ['=0 direct=','=-1 direct='],[targets[0],'a'.repeat(16)],['00:00:05','00:00:65']])
    assert.throws(()=>decodeHost(a.replace(s,t)));
  for(const [s,t] of [['queue=graphics','queue=compute'],['pair97','pair89'],['hz=1000000','hz=9007199254740992'],
    ['a_count=','count='],[targets[0],targets[0].toUpperCase()],['v1 hash','v2 hash']])
    assert.throws(()=>decodePair(b.replace(s,t)));
});
test('rejects missing, duplicated, crossed or reordered records',()=>{
  for(const i of [0,1,2,3]){
    reject(f=>f.lines.splice(i,1));
    reject(f=>f.lines.push(f.lines[i]));
    reject(f=>f.lines[i]=f.lines[i].replace(targets[i>>1],targets[1-(i>>1)]));
    reject(f=>f.lines[i]=f.lines[i].replace('00:00:05','00:00:10'),/outside/);
  }
  reject(f=>[f.lines[1],f.lines[3]]=[f.lines[3],f.lines[1]],/reordered/);
  reject(f=>f.lines[1]=f.lines[1].replace('200000Z','300001Z'),/outside/);
});
test('one invalid host row invalidates the comparison',()=>{
  for(const name of ['host','empty','skipped','direct','indirect','fallback','lean','unbuilt'])
    reject(f=>f.lines[2]=f.lines[2].replace(new RegExp(' '+name+'=\\d+'),' '+name+'=1'),/host indirect/);
});
test('cross-checks clock, counts, complete GPU groups and secondary queue',()=>{
  reject(f=>f.rows[0].graphics.hz++,/frequency/);
  reject(f=>f.rows[1].graphics.entries.pop(),/compute group/);
  reject(f=>f.rows[1].graphics.entries.push(f.rows[1].graphics.entries[0]),/compute group/);
  reject(f=>f.rows[1].graphics.entries[1].ticks++,/tick mismatch/);
  reject(f=>f.rows[2].compute.stretches++,/compute queue/);
  reject(f=>f.lines[1]=f.lines[1].replace('frames=131','frames=133'),/frame count/);
  reject(f=>f.lines[1]=f.lines[1].replace(/a_count=\d+/,'a_count=1'),/stretches/);
  reject(f=>f.lines[1]=f.lines[1].replace(/a_ticks=\d+/,'a_ticks=9007199254740991'),/unsafe total/);
  reject(f=>f.lines[1]=f.lines[1].replace(/a_count=\d+/,'a_count=1').replace(/b_count=\d+/,'b_count=130'),/unbalanced/);
});
test('balanced individual intervals cannot mask a reset between intervals',()=>{
  const phases=fixture(0,2,[129,129,129,129,129,129,129,129]);
  for(let i=0;i<8;i++)
    phases.lines[i*4+1]=phases.lines[i*4+1].replace(/a_count=\d+/,'a_count=65').replace(/b_count=\d+/,'b_count=64');
  assert.throws(()=>run(phases),/inconsistent ABBABAAB/);
});
