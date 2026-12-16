// Static counts, not driver ISA or per-frame estimates. Disassembly is consumed in memory.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parseVsh5,blake3} from './remat-cache.mjs';
import {card,remat,probe} from './native-modes.mjs';
import {assess} from './remat-proof.mjs';
const root=resolve(import.meta.dirname,'..'),out=join(root,'reports',remat);
const exe=join(out,'remat-dxc.exe');
const sdk=String.raw`C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64\dxcompiler.dll`;
const helperHash='1AD3430BEF269408A9817BB3A105522F7021482C2E4DA03B4A3D02999EB39EFC';
function read(path,max=32<<20){
  const m=fs.lstatSync(path);
  assert(m.isFile()&&!m.isSymbolicLink()&&m.size>0&&m.size<=max&&fs.realpathSync.native(path)===path);
  const b=fs.readFileSync(path);assert.equal(b.length,m.size);return b;
}
const sha=b=>createHash('sha256').update(b).digest('hex').toUpperCase();
export function loadPair(){
  const proof=JSON.parse(read(join(out,'proof.json')));
  const cache=JSON.parse(read(join(out,'startup-cache.json')));
  assert.deepEqual(assess(proof.runs,cache),proof);
  assert(proof.directMappingConfirmed);
  const scan=read(join(out,'dxc-scan.log')).toString();
  assert(scan.includes('SHA256 '+helperHash)&&scan.includes('remat-dxc.exe found no threats.')&&scan.trimEnd().endsWith('ExitCode 0'));
  assert.equal(sha(read(sdk,80<<20)),'97ABD3B3083607DC29CC3F8EAE56C39C349B76EE3C20DEEB2F66258708E55BD8');
  return [card,remat].map((mode,i)=>{
    const entry=proof.runs[i].entries[probe],key=entry.key;
    assert.match(key,/^[0-9a-f]{64}$/);
    const path=join(root,'play-off/tests/c8e5b03b2452caf7c343',mode,'cache/shaders',key.slice(0,2),key.slice(2));
    const data=read(path);
    const meta=parseVsh5(key,data);
    assert.equal(meta.stage,7);assert.equal(meta.dxilBytes,entry.bytes);
    assert.equal(meta.dxilSha256,i?'c5f1145f0d23d2146d0efa8ea8f745ae93e6eb286cee0480abcaa18c79ea9d93':'1b40b1d6a7d45f9bc0d5cd142c23517c73268bd9def0eef95f7fb8163821ca2b');
    assert.equal(blake3(data.subarray(12,12+entry.bytes)).toString('hex'),entry.dxil);
    assert.equal(sha(read(exe)),helperHash);
    const r=spawnSync(exe,[],{cwd:out,input:data.subarray(8,12+entry.bytes),maxBuffer:16<<20,
      windowsHide:true,timeout:15000,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR}});
    assert.equal(r.status,0,'SDK disassembler failed');
    return {mode,sha256:meta.dxilSha256,ir:r.stdout.toString('utf8')};
  });
}

// Only the single-entry, void(), numeric SSA subset emitted for the target shader.
// Phi inputs are edge uses. A branch target is a block, never an SSA value.
export function flow(text){
  const lines=text.split(/\r?\n/);
  const functions=lines.filter(l=>l.startsWith('define '));
  assert(functions.length===1&&/^define void @[\w.]+\(\) \{$/.test(functions[0]));
  const blocks=[],byId=new Map(),defs=new Set(),ops={},calls={};
  const add=id=>{
    assert(!byId.has(id)&&!defs.has(id),'redefined block');
    const b={index:blocks.length,id,rows:[],edges:[],incoming:new Set(),parents:[],edgeUse:new Map()};
    blocks.push(b);byId.set(id,b);return b;
  };
  const digits=s=>Array.from(s.matchAll(/%(\d+)\b/g),m=>+m[1]);
  let current=add(0),done=false;
  for(let index=lines.indexOf(functions[0])+1;index<lines.length;++index){
    let s=lines[index];
    if(s.trim()==='}'){done=true;break}
    const label=/^\s*; <label>:(\d+)\b/.exec(s);
    if(label){current=add(+label[1]);continue}
    s=s.split(';')[0].trim();
    if(!s)continue;
    assert(!current.end,'instruction after terminator');
    const [,result,op]=/^(?:%(\d+) = )?([a-z]+)\b/.exec(s)??[];
    assert(op&&/^(call|extractvalue|add|and|mul|lshr|ashr|sub|bitcast|shl|uitofp|fmul|xor|fadd|fcmp|icmp|select|fdiv|udiv|fsub|br|switch|phi|or|getelementptr|store|fptosi|fptoui|atomicrmw|load|zext|sext|trunc|sitofp|ret)$/.test(op),'unknown operation '+op);
    const def=result===undefined?null:+result;
    if(def!==null){assert(!defs.has(def)&&!byId.has(def),'redefined value');defs.add(def)}
    ops[op]=(ops[op]??0)+1;
    const rhs=s.replace(/^%\d+ = /,'');
    let uses=digits(rhs);
    if(op==='call'){
      const name=/@dx\.op\.([\w.]+)\(/.exec(s)?.[1];assert(name,'unexpected call');
      calls[name]=(calls[name]??0)+1;
    }
    if(op==='phi'){
      assert(current.rows.every(r=>r.phi)&&def!==null);
      const source=new Set();
      for(const m of rhs.matchAll(/\[\s*([^,\]]+),\s*%(\d+)\s*\]/g)){
        const pred=+m[2];assert(!source.has(pred));source.add(pred);
        if(!current.edgeUse.has(pred))current.edgeUse.set(pred,new Set());
        for(const v of digits(m[1]))current.edgeUse.get(pred).add(v);
      }
      assert(source.size&&source.size===rhs.split('[').length-1);
      current.phiPreds??=[];current.phiPreds.push(source);uses=[];
    }
    if(op==='br'){
      current.edges=Array.from(rhs.matchAll(/label %(\d+)/g),m=>+m[1]);
      assert([1,2].includes(current.edges.length));
      uses=digits(rhs.replace(/label %\d+/g,''));current.end=true;
    }
    if(op==='switch'){
      // DXC prints the default target followed by one i32 case per line.
      // Only the selector is a value. Multiple edges to one target need
      // separate phi-edge handling, outside this restricted reader.
      const m=/^switch i32 %(\d+), label %(\d+) \[$/.exec(s);
      assert(m,'bad switch');uses=[+m[1]];current.edges=[+m[2]];
      const keys=new Set();
      while(++index<lines.length&&lines[index].trim()!==']'){
        const a=/^i32 (-?\d+), label %(\d+)$/.exec(lines[index].trim());
        assert(a&&+a[1]>=-2147483648&&+a[1]<=2147483647&&!keys.has(+a[1]),'bad case');
        keys.add(+a[1]);current.edges.push(+a[2]);
      }
      assert(index<lines.length&&keys.size&&new Set(current.edges).size===current.edges.length,'bad switch edges');
      current.end=true;
    }
    if(op==='ret'){assert.equal(rhs,'ret void');current.end=true}
    current.rows.push({def,uses,phi:op==='phi'});
  }
  assert(done&&blocks.length<=10000&&defs.size>0&&defs.size<100000);
  for(const b of blocks){
    assert(b.end);
    for(const edge of b.edges){assert(byId.has(edge),'unknown block');byId.get(edge).parents.push(b)}
    for(const v of [...b.rows.flatMap(r=>r.uses),...Array.from(b.edgeUse.values()).flatMap(v=>[...v])])
      assert(defs.has(v),'undefined value');
  }
  for(const b of blocks)for(const preds of b.phiPreds??[])assert.deepEqual(preds,new Set(b.parents.map(p=>p.id)));
  const seen=new Set([0]),visit=[blocks[0]];
  while(visit.length)for(const id of visit.pop().edges)if(!seen.has(id)){seen.add(id);visit.push(byId.get(id))}
  assert.equal(seen.size,blocks.length,'unreachable blocks');
  function backward(b,record){
    const live=new Set();
    for(const id of b.edges){
      const to=byId.get(id);
      for(const v of to.incoming)live.add(v);
      for(const v of to.edgeUse.get(b.id)??[])live.add(v);
    }
    let peak=live.size;
    for(let j=b.rows.length-1;j>=0;j--){
      const r=b.rows[j];
      if(record&&!r.phi)record.push(live.size);
      if(r.def!==null)live.delete(r.def);
      for(const v of r.uses)live.add(v);
      peak=Math.max(peak,live.size);
    }
    if(record)b.peak=peak;
    return live;
  }
  const queue=blocks.slice(),waiting=new Set(queue);
  let steps=0;
  while(queue.length){
    assert(++steps<500000,'liveness did not converge');
    const b=queue.pop();waiting.delete(b);
    const now=backward(b);
    if(now.size===b.incoming.size)continue;
    assert(now.size>b.incoming.size);
    b.incoming=now;
    for(const p of b.parents)if(!waiting.has(p)){queue.push(p);waiting.add(p)}
  }
  assert.equal(blocks[0].incoming.size,0,'external definition or non-dominating value');
  const counts=[];
  for(const b of blocks)assert.deepEqual(backward(b,counts),b.incoming);
  counts.sort((x,y)=>x-y);
  const q=f=>counts[Math.ceil(f*counts.length)-1];
  const graph=blocks.map(b=>b.edges.map(id=>byId.get(id).index));
  return {instructions:blocks.reduce((n,b)=>n+b.rows.length,0),blocks:blocks.length,ssa:defs.size,
    graph:sha(JSON.stringify(graph)),ops,calls,afterNonPhi:{samples:counts.length,median:q(.5),p95:q(.95),p99:q(.99),
      max:q(1),mean:+(counts.reduce((a,v)=>a+v,0)/counts.length).toFixed(4)},
    peaks:blocks.map(b=>b.peak)};
}
export function compareFlow(x,y){
  const {peaks:a,...control}=flow(x),{peaks:b,...trial}=flow(y);
  assert.equal(control.graph,trial.graph,'control flow changed');
  const diff={};
  for(const k of new Set([...Object.keys(control.ops),...Object.keys(trial.ops)])){
    const change=(trial.ops[k]??0)-(control.ops[k]??0);
    if(change)diff[k]=change;
  }
  const blockDelta=b.map((p,i)=>p-a[i]);
  return {control,trial,changes:diff,sameCallCounts:Object.keys({...control.calls,...trial.calls}).every(k=>control.calls[k]===trial.calls[k]),
    peakByBlock:{lower:blockDelta.filter(v=>v<0).length,same:blockDelta.filter(v=>v===0).length,higher:blockDelta.filter(v=>v>0).length},
    note:'Static live SSA values after each non-phi instruction. No path or frequency weights. Vector, scalar, handle and aggregate results each count as one. No driver ISA, occupancy, quality or timing inference.'};
}
if(import.meta.main){
  const [a,b]=loadPair();
  console.log(JSON.stringify({probe,inputs:[a.sha256,b.sha256],...compareFlow(a.ir,b.ir)},null,2))
}
