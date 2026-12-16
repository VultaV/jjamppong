// Read only the diagnostic text emitted by the local compiler. Never returns shader code.
import assert from 'node:assert/strict';
const sum=a=>a.reduce((x,y)=>x+y,0);
export function classify(ir){
  const lines=ir.split(/\r?\n/), ops=new Map(),barriers=[];
  let unknown=false;
  for(const line of lines){
    if(line.includes('call void @dx.op.barrier(')){
      const m=/@dx\.op\.barrier\(i32 80, i32 (\d+)\)/.exec(line);
      if(!m)unknown=true;else barriers.push(+m[1]);
    }
    if(!line.includes('call %dx.types.Handle @dx.op.annotateHandle('))continue;
    const m=/^\s*(%\d+) = .+ResourceProperties \{ i32 (\d+), i32 \d+ \}/.exec(line);
    if(!m){unknown=true;continue}
    const prop=+m[2];
    if(!(prop&4096))continue;
    assert(!ops.has(m[1]));
    const coherent=!!(prop&16384);
    assert.equal(coherent,line.includes('globallycoherent'));
    ops.set(m[1],{coherent,stores:0,loads:0,atomics:0,other:0});
  }
  for(const line of lines){
    const code=line.split(';',1)[0].replace(/^\s*%\d+ = /,'');
    for(const [token] of code.matchAll(/%\d+\b/g)){
      const view=ops.get(token);
      if(!view)continue;
      const kind=code.match(/@dx\.op\.(\w+)/)?.[1];
      if(['textureStore','bufferStore','rawBufferStore'].includes(kind))view.stores++;
      else if(['textureLoad','bufferLoad','rawBufferLoad'].includes(kind))view.loads++;
      else if(kind?.startsWith('atomic'))view.atomics++;
      else view.other++;
    }
  }
  const views=[...ops.values()],flagged=views.filter(x=>x.coherent);
  const onlyWrites=v=>v.stores>0&&v.atomics+v.loads+v.other===0;
  const group=!flagged.length?'none':unknown?'unknown':flagged.some(v=>v.atomics)?'atomic':
    flagged.every(onlyWrites)?views.every(onlyWrites)?'storeOnly':'mixed':'readOrUnknown';
  return {barriers,flagged,views:views.length,unknown,group};
}
export function screen(programs){
  const seen=new Set();
  const rows=programs.map(({id,ir,byRun})=>{
    assert(/^[0-9a-f]{16}$/.test(id)&&!seen.has(id));
    seen.add(id);
    assert(byRun.length===7&&byRun.every(n=>Number.isFinite(n)&&n>0));
    return {id,byRun,...classify(ir)};
  });
  const groups={};
  for(const [name,filter] of Object.entries({
    barrier:x=>x.barriers.length>0,flagged:x=>x.flagged.length>0,
    storeOnly:x=>x.group==='storeOnly',mixed:x=>x.group==='mixed',atomic:x=>x.group==='atomic'
  })){
    const list=rows.filter(filter);
    const ms=Array.from({length:7},(_,i)=>+sum(list.map(x=>x.byRun[i])).toFixed(6));
    groups[name]={count:list.length,min:Math.min(...ms),max:Math.max(...ms),ms};
  }
  return {count:seen.size,groups,unknown:rows.filter(x=>x.unknown).length,
    candidates:rows.filter(x=>x.flagged.length),bindingAliasVerified:false,speedup:null};
}
