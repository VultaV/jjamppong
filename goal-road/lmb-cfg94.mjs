// Offline DXIL control-flow checks. Input is a pair of disassembly strings.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=source=>createHash('sha256').update(source).digest('hex');

// Observe the next query operation on every outgoing path. A total count
// of Proceed calls cannot tell which branch reaches the loop latch.
const ops=new Map([
  ['TraceRayInline',[179,'trace']],['Proceed.i1',[180,'proceed']],
  ['Abort',[181,'abort']],['CommitNonOpaqueTriangleHit',[182,'commit']],
  ['StateScalar.i32',[184,'status']]
]);
function graph(text){
  const body=text.split(/^define void @main\(\) \{\r?$/m);
  assert.equal(body.length,2,'expected one main');
  const end=body[1].split(/^\}\r?$/m);
  assert.equal(end.length,2,'missing main end');
  const blocks=new Map(),events=[],effects=[];
  function add(id){
    assert(!blocks.has(id),'duplicate label');
    const b={id,lines:[],edges:[]};
    blocks.set(id,b);
    return b;
  }
  let b=add(0);
  for(const raw of end[0].split(/\r?\n/)){
    const label=/^\s*; <label>:(\d+)\b/.exec(raw);
    if(label){b=add(Number(label[1]));continue}
    const line=raw.split(';')[0].trim();
    if(!line)continue;
    const row={line};
    if(/^br |^switch |^i32 -?\d+, label /.test(line))
      b.edges.push(...Array.from(line.matchAll(/label %(\d+)/g),m=>Number(m[1])));
    if(line.includes('@dx.op.')){
      const m=/@dx\.op\.rayQuery_([\w.]+)\(i32 (\d+), i32 %(\d+)(?:,|\))/.exec(line);
      if(m&&ops.has(m[1])&&(m[1]!=='StateScalar.i32'||m[2]==='184')){
        const [code,kind]=ops.get(m[1]);
        assert.equal(Number(m[2]),code,'wrong query opcode');
        row.event={kind,q:Number(m[3]),block:b.id,pos:b.lines.length};
        events.push(row.event);
      }
      // Compare intrinsic names, types and literals independent of SSA
      // numbering. A merged abort block can legitimately remove a call.
      if(row.event?.kind!=='abort')effects.push(line.replace(/%\d+\b/g,'%v'));
    }
    b.lines.push(row);
  }
  for(const block of blocks.values()){
    assert(block.lines.length,'empty block');
    for(const id of block.edges)assert(blocks.has(id),'bad branch target');
  }
  function next(e){
    const found=new Set(),visited=new Set(),visiting=new Set();
    function walk(id,start){
      const key=id+':'+start;
      assert(!visiting.has(key),'unresolved cycle between query events');
      if(visited.has(key))return;
      visiting.add(key);
      const block=blocks.get(id);
      for(let j=start;j<block.lines.length;j++){
        const {event,line}=block.lines[j];
        if(event){
          assert.equal(event.q,e.q,'crossed into a different query');
          found.add(event);
          visiting.delete(key);visited.add(key);return;
        }
        if(e.kind==='commit'||e.kind==='abort'){
          assert(!line.includes('call ')&&!/\b(?:store|atomicrmw)\b/.test(line),
            'unexpected operation after commit or abort');
        }
      }
      assert(block.edges.length,'query ended without a required event');
      for(const target of block.edges)walk(target,0);
      visiting.delete(key);visited.add(key);
    }
    walk(e.block,e.pos+1);
    return [...found];
  }
  return {events,next,intrinsics:sha(JSON.stringify(effects.sort()))};
}

export function inspectCfg(text){
  const {events,next,intrinsics}=graph(text);
  const queries=events.filter(e=>e.kind==='trace').map(e=>e.q);
  assert.equal(queries.length,2,'expected both shadow queries');
  assert.equal(new Set(queries).size,2);
  assert(events.every(e=>queries.includes(e.q)),'unmatched query');
  const paths=queries.map(q=>{
    const all=kind=>events.filter(e=>e.q===q&&e.kind===kind);
    const one=(rows,kind)=>{
      assert.equal(rows.length,1,'expected one '+kind+' for query '+q);
      assert.equal(rows[0].kind,kind);
      return rows[0];
    };
    const trace=one(all('trace'),'trace'),commit=one(all('commit'),'commit');
    const status=one(all('status'),'status');
    const entry=one(next(trace),'proceed');
    const accepted=one(next(commit),'abort');
    const dest=next(accepted);
    assert.equal(dest.length,1);
    assert(['proceed','status'].includes(dest[0].kind),'bad committed path');
    const proceeds=all('proceed');
    assert(proceeds.length===1||proceeds.length===2);
    const exits=new Set(proceeds.flatMap(next));
    const pick=kind=>[...exits].filter(e=>e.kind===kind);
    const cap=one(pick('abort'),'abort');
    assert.equal(one(next(cap),'status'),status);
    assert.equal(one(pick('commit'),'commit'),commit);
    assert.equal(one(pick('status'),'status'),status);
    const retry=one(pick('proceed'),'proceed');
    assert.equal(exits.size,4,'unexpected query transition');
    assert.equal(new Set([entry,retry]).size,proceeds.length);
    assert.equal(new Set([cap,accepted]).size,all('abort').length);
    assert(dest[0]===retry||dest[0]===status);
    return {q,entry:entry.block,commit:commit.block,acceptedAbort:accepted.block,
      capAbort:cap.block,retry:retry.block,status:status.block,afterAccepted:dest[0].kind};
  });
  return {intrinsics,paths};
}

export function compare(before,after){
  const a=inspectCfg(before),b=inspectCfg(after);
  assert.equal(a.intrinsics,b.intrinsics,'unexpected intrinsic or literal change');
  const routes=x=>x.paths.map(p=>p.afterAccepted);
  assert.deepEqual(routes(a),['proceed','proceed'],'unexpected control CFG');
  const changed=b.paths.every(p=>p.afterAccepted==='status');
  if(!changed)assert.deepEqual(routes(b),routes(a),'partial candidate CFG change');
  return {intrinsics:a.intrinsics,changed,before:a.paths,after:b.paths};
}
