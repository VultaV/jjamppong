// Offline two-shader comparison. Supply the complete log and the validated
// whole GPU intervals from blocks(text,window,{native:true}). No subprocesses.
import assert from 'node:assert/strict';
import {decodePair as decode78,paired} from './lmb-ab78.mjs';
import {timeKey} from './lmb-ab89.mjs';
export const targets=Object.freeze(['002e93a6cc2aa355','96ccb14ef981fd85']);
const lines=b=>b.toString().trimEnd().split(/\r?\n/);
const add=(a,b)=>{
  const n=a+b;
  assert(Number.isSafeInteger(n)&&n>=0,'unsafe total');
  return n;
};
const one=(xs,why)=>{assert.equal(xs.length,1,why);return xs[0]};
const checkHash=hash=>assert(targets.includes(hash),'unexpected shader');

export function decodePair(line){
  const m=/\bGPU pair97 v1 hash=([0-9a-f]{16}) queue=/.exec(line);
  assert(m,'malformed GPU pair97 v1');
  checkHash(m[1]);
  const row=decode78(line.replace(m[0],'GPU pair v1 queue='));
  assert.equal(row.queue,'graphics','unexpected second queue');
  return {hash:m[1],...row};
}

export function decodeHost(line){
  const m=/^(\S+Z)\s+INFO\s+larp_gpu::shadow_report: Jjamppong shadow commands shader=([0-9a-f]{16}) family=local host=(\d+) empty=(\d+) skipped=(\d+) direct=(\d+) indirect=(\d+) fallback=(\d+) lean=(\d+) unbuilt=(\d+)$/.exec(line);
  assert(m,'malformed shadow report');
  timeKey(m[1]);checkHash(m[2]);
  const fields=m.slice(3).map(Number);
  assert(fields.every(Number.isSafeInteger),'invalid shadow count');
  const [host,empty,skipped,direct,indirect,fallback,lean,unbuilt]=fields;
  return {at:m[1],hash:m[2],host,empty,skipped,direct,indirect,fallback,lean,unbuilt};
}

function phases(samples){
  const starts=[];
  for(let start=0;start<8;start++){
    let phase=start;
    if(samples.every(r=>{
      let a=4*Math.floor(r.frames/8);
      for(let i=0;i<r.frames%8;i++)if('ABBABAAB'[phase++%8]==='A')a++;
      return a===r.a_count;
    }))starts.push(start);
  }
  assert(starts.length,'inconsistent ABBABAAB across reports');
  return starts;
}

// Keep every full interval. Discard the two partial edges using only the
// previously validated window, before inspecting either shader's timings.
export function checkTotals(text,{precedingEnd,rows}){
  assert(rows.length>=2,'insufficient GPU reports');
  const lo=timeKey(precedingEnd),hi=timeKey(rows.at(-1).end);
  assert(lo<hi);
  const inside=r=>timeKey(r.at)>lo&&timeKey(r.at)<=hi;
  const log=lines(text);
  const pairs=log.filter(s=>s.includes('larp_gpu::jjam_ab:')||s.includes('GPU pair97')).map(decodePair).filter(inside);
  const hosts=log.filter(s=>targets.some(h=>s.includes('shadow commands shader='+h))).map(decodeHost).filter(inside);
  const frames=rows.reduce((n,r)=>add(n,r.frames),0);
  assert.equal(pairs.length,rows.length*2,'incomplete GPU pair coverage');
  assert.equal(hosts.length,rows.length*2,'incomplete host coverage');
  const programs=targets.map((hash,j)=>{
    const commands=hosts.filter(s=>s.hash===hash);
    assert.equal(commands.length,rows.length,'host rows per shader');
    const samples=[],proof=rows.map(({end,graphics:g,compute:c,frames},i)=>{
      const start=i?rows[i-1].end:precedingEnd;
      const {hash:actual,...p}=pairs[i*2+j],h=commands[i];
      assert.equal(actual,hash,'missing or reordered hash');
      assert.equal(p.frames,frames,'wrong pair frame count');
      assert.equal(p.hz,g.hz,'unexpected GPU frequency');
      assert(timeKey(start)<timeKey(p.at)&&timeKey(p.at)<=timeKey(g.at)&&
        timeKey(g.at)<=timeKey(end),'GPU pair outside its report');
      assert(timeKey(start)<timeKey(h.at)&&timeKey(h.at)<=timeKey(end),'shadow commands outside their report');
      assert(!c.kinds&&!c.total&&!c.stretches&&!c.entries.length,'compute queue active');
      const group=one(g.entries.filter(e=>e.key==='compute.'+hash),'missing or ambiguous compute group');
      assert.equal(add(p.a_ticks,p.b_ticks),group.ticks,'GPU group tick mismatch');
      assert.equal(add(p.a_count,p.b_count),frames,'unexpected stretches per report');
      assert(h.host===frames&&h.indirect===frames&&!h.empty&&!h.skipped&&!h.direct&&
        !h.fallback&&!h.lean&&!h.unbuilt,'incomplete host indirect evidence');
      samples.push(p);
      return {start,end,frames,ticks:group.ticks,hostAt:h.at,host:h.host,indirect:h.indirect};
    });
    const stats=paired(samples);
    return {...stats,shader:hash,possibleStarts:phases(samples),hostIndirect:commands.reduce((n,r)=>add(n,r.indirect),0),proof};
  });
  const sharedStarts=programs[0].possibleStarts.filter(p=>programs[1].possibleStarts.includes((p+2)%8));
  return {precedingEnd,end:rows.at(-1).end,intervals:rows.length,frames,programs,sharedStarts,
    scope:'Independent PSO counters. A common starting phase is only a compatibility check. CPU indirect counts are logical commands. GPU stretches may include split work, zero groups and intervening commands. No per-frame, same-list or image equivalence is inferred.'};
}

export function summary(pair){
  return pair.programs.map(({shader,aCount,bCount,aMsPerStretch,bMsPerStretch,deltaMsPerStretch,
    deltaPct,consistency,hostIndirect,possibleStarts})=>({
    shader,aCount,bCount,aMsPerStretch,bMsPerStretch,deltaMsPerStretch,deltaPct,
    matchedDeltaPct:consistency.matchedWeightDeltaPct,intervals:consistency.counts,hostIndirect,possibleStarts
  }));
}
