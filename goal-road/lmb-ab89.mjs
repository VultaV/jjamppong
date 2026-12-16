// 89 uses the same timestamp contract and balance rules as 78, with a different PSO pair.
import assert from 'node:assert/strict';
import {decodePair as decode78,paired} from './lmb-ab78.mjs';
const shader='2dc364df5d3278b8';
export function decodePair(line){
  assert(typeof line==='string'&&/\bGPU[ \t]+pair89[ \t]+v1\b/.test(line),'expected GPU pair89 v1');
  return decode78(line.replace(/\bpair89\b/,'pair'));
}
export function timeKey(stamp){
  const m=typeof stamp==='string'&&/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(stamp);
  const ms=m&&Date.parse(m[1]+'Z');
  assert(m&&Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,19)===m[1],'invalid UTC timestamp');
  return m[1]+'.'+(m[2]??'').padEnd(9,'0');
}

function addCount(a,b){
  assert(Number.isSafeInteger(a+b),'unsafe combined stretch count');
  return a+b;
}

export function checkTotals(pairs,precedingEnd,rows){
  assert.equal(pairs.length,rows.length,'incomplete pair coverage');
  const proof=rows.map(({end,graphics:g,compute:c,frames},i)=>{
    const p=pairs[i],target='compute.'+shader;
    assert.equal(p.frames,frames,'pair frame count');
    assert.equal(p.hz,g.hz,'pair clock');
    assert(timeKey(p.at)>timeKey(i?rows[i-1].end:precedingEnd)&&timeKey(p.at)<=timeKey(g.at)&&timeKey(g.at)<=timeKey(end),'pair outside report');
    assert(!c.kinds&&!c.total&&!c.entries.length,'unexpected compute queue activity');
    const matches=g.entries.filter(e=>e.key===target);
    assert.equal(matches.length,1,'missing or ambiguous compute group');
    const ticks=matches[0].ticks;
    assert.equal(ticks,addCount(p.a_ticks,p.b_ticks),'group total');
    assert.equal(addCount(p.a_count,p.b_count),frames,'stretch count differs from frame count');
    return {end,frames,ticks,count:addCount(p.a_count,p.b_count)};
  });
  const stats=paired(pairs);
  // Only the phase is unknown. A valid series admits a single continuous
  // rotation, with no restart per report. This cannot prove bind order.
  const possibleStarts=[];
  for(let start=0;start<8;start++){
    let i=start;
    if(pairs.every(p=>{
      let a=4*Math.floor(p.frames/8);
      for(let r=0;r<p.frames%8;r++)if('ABBABAAB'[i++%8]==='A')a++;
      return p.a_count===a;
    }))possibleStarts.push(start);
  }
  assert(possibleStarts.length,'counts incompatible with continuous ABBABAAB');
  return {precedingEnd,proof,...stats,shader,possibleStarts};
}
