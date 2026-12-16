// Offline eligibility model for Kelvaroq 0.3.1 test.46 (see trials/100).
// Inputs are anonymous metadata, never addresses. Nothing moves or binds memory.
import assert from 'node:assert/strict';
const uint=x=>Number.isSafeInteger(x)&&x>=0;
const MiB=2**20;

// Interpret the supplied budget as fixed. For a raw DXGI sample this is a
// scenario, not test.46's adjusted budget or its pressure/trim state.
export function placement({used,budget,placed=null,request=0}){
  assert(uint(used)&&uint(budget)&&budget>0&&uint(request)&&(placed===null||uint(placed)));
  const stats={headroom:budget-used,overBudget:used>budget};
  if(budget<7680*MiB)return {...stats,ceiling:null,short:null};
  const margin=Math.max(256*MiB,Math.floor(budget/32));
  const ceiling=Math.min(budget-margin,Math.floor(budget/10)*8);
  const remaining=ceiling-used-request;
  assert(Number.isSafeInteger(remaining));
  // Additional placements can only reduce room. Never infer that they were zero.
  return {...stats,ceiling,short:remaining<0?true:placed===null?null:placed>remaining};
}

// cardmem prints card and budget in whole MiB, rounded down. Even if the
// entire Copies pool disappeared byte for byte, could that cross 80%?
// This is an optimistic bound, not a claim about residency or eligibility.
export function poolBound({cardMiB,budgetMiB,copiesMiB}){
  const copies=copiesMiB*MiB;
  assert(uint(cardMiB)&&uint(budgetMiB)&&budgetMiB>=7680&&uint(copies));
  const lo=cardMiB*MiB-copies-Math.floor(((budgetMiB+1)*MiB-1)/10)*8;
  const hi=(cardMiB+1)*MiB-1-copies-Math.floor(budgetMiB*MiB/10)*8;
  assert(uint((budgetMiB+1)*MiB)&&uint((cardMiB+1)*MiB));
  return {residualMinBytes:lo,residualMaxBytes:hi,stillShort:lo>0?true:hi<=0?false:null};
}

// Each slot represents one live generation. 'covered' requires reliable
// request history since birth or over the last 64 frames, whichever is shorter.
export function directPlan(snapshot,frame,slots){
  const {short}=placement({...snapshot,request:0});
  assert(uint(frame)&&Array.isArray(slots));
  const cold=[],hot=[],seen=new Set();
  let unknown=0;
  for(const s of slots){
    assert(typeof s.id==='string'&&s.id.length&&!seen.has(s.id),'ambiguous object');
    seen.add(s.id);
    assert(uint(s.bytes)&&s.bytes>0&&uint(s.generation)&&uint(s.born)&&s.born<=frame);
    assert(Array.isArray(s.asks)&&s.asks.every(n=>uint(n)&&n>=s.born&&n<=frame));
    if(s.uploaded===false||s.inClass===false)continue;
    if(s.covered!==true||s.uploaded!==true||s.inClass!==true||typeof s.direct!=='boolean'){
      unknown++;
      continue;
    }
    const active=new Set(s.asks.filter(n=>frame-n<64)).size;
    const item={id:s.id,generation:s.generation,bytes:s.bytes,active};
    if(s.direct){
      if(short===false||active>=4)hot.push(item);
      else if(short===null)unknown++;
    }else if(s.bytes>=65536&&frame-s.born>=64&&active===0){
      if(short===true)cold.push(item);
      else if(short===null)unknown++;
    }
  }
  cold.sort((a,b)=>b.bytes-a.bytes);
  const cutTied=cold.length>64&&cold[63].bytes===cold[64].bytes;
  const direct=cold.slice(0,64);
  const candidateBytes=direct.reduce((n,x)=>n+x.bytes,0);
  assert(uint(candidateBytes));
  return {short,unknown,directCount:direct.length,candidateBytes,localCount:Math.min(hot.length,64),
    considerDirect:cutTied?null:direct,considerLocal:hot.length>64?null:hot,
    changesApplied:0,eligibilityVerified:false};
}
