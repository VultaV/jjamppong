// Offline-only. All event IDs are CPU observations and preserve uint64 values.
// An ordered CPU log is not evidence that the GPU executed any command.
import assert from 'node:assert/strict';

const kinds = new Map([
  [1,'request'],[2,'enter'],[3,'pending'],[4,'encoded'],[5,'submitted'],
  [6,'cancelled'],[7,'removed'],[8,'rehydrate'],[9,'prepared'],
  [10,'absent'],[11,'noLatest'],[12,'nonTop'],[13,'foreign'],[14,'conflict'],
  [15,'wrongKind'],[16,'unbuilt'],[20,'selected']
]);
const hex = x => BigInt(x).toString(16).padStart(16,'0');
const number = x => {const n=Number(x);assert(Number.isSafeInteger(n)&&n>=0);return n};
export function parse(log) {
  const rows = [], lines = log.split(/\r?\n/).filter(x=>x.includes('JJAM85 ')).map(x=>{
    const match=/^(\S+Z)\s+INFO\s+larp_gpu::rt::first85: JJAM85 (.*)$/.exec(x);
    assert(match&&Number.isFinite(Date.parse(match[1])),'malformed journal marker');
    return match[2];
  });
  const head=/^start first=(\d+) span=10 count=(\d+) active=0$/.exec(lines[0]);
  assert(head,'unknown journal or concurrent close');
  const first=number(head[1]),count=number(head[2]);
  assert(first>0&&count>0&&count<=8192&&lines.length===Math.ceil(count/16)+2);
  assert.equal(lines.at(-1),'end count='+count+' overflow=0');
  for (const [i,line] of lines.slice(1,-1).entries()){
    const prefix='part='+i+' rows=';
    assert(line.startsWith(prefix),'missing or duplicate part');
    const src=line.slice(prefix.length);
    assert(/^\[\[\d+(, \d+){9}\](, \[\d+(, \d+){9}\]){0,15}\]$/.test(src),'invalid row shape');
    const part=JSON.parse(src.replace(/\d+/g,'"$&"'));
    assert.equal(part.length,Math.min(count-rows.length,16));
    for(const row of part){
      assert(row.every(n=>BigInt(n)<=0xffffffffffffffffn));
      const [us,frame,thread,code]=row.slice(0,4).map(number);
      const [at,list,writer,allocation,build,hash]=row.slice(4).map(hex);
      assert(kinds.has(code)&&thread>0&&frame>=first&&frame<first+10&&BigInt(row[4])>0n);
      assert.equal(BigInt(row[8])!==0n,[3,5,6,7,12,13,14,15,20].includes(code));
      if([3,5,6].includes(code)) assert.equal(list,writer);
      if(code<10)assert.equal(hash,hex(0));
      rows.push({seq:rows.length,us,frame,thread,kind:kinds.get(code),at,list,writer,allocation,build,hash});
    }
  }
  assert.equal(rows.length,count);
  return {first,rows};
}

// Bind a skipped operation to the exact preceding read of the same
// shader, address and command list. Later selections are CPU evidence only.
export function investigate({rows,first}) {
  const by = new Map();
  const counts = {};
  for(const row of rows){
    if(!by.has(row.at))by.set(row.at,[]);
    by.get(row.at).push(row);
    counts[row.kind]=(counts[row.kind]??0)+1;
  }
  const missing=[];
  const misses=rows.filter(x=>x.kind==='unbuilt');
  for(const skip of misses) {
    const chain=by.get(skip.at);
    const read=chain.findLast(x=>x.seq<skip.seq && x.list===skip.list&&x.thread===skip.thread&&x.hash===skip.hash);
    assert(read && ['absent','noLatest','nonTop'].includes(read.kind),'orphan unbuilt warning');
    const firstAfter=(k,filter=()=>true)=>chain.find(x=>x.kind===k&&x.seq>read.seq&&filter(x));
    const select=firstAfter('selected',x=>x.hash===skip.hash);
    const pending=select?chain.find(x=>x.kind==='pending'&&x.build===select.build):null;
    const submit=select?chain.find(x=>x.kind==='submitted'&&x.build===select.build):null;
    if(select) {
      assert(pending&&pending.seq<select.seq&&pending.writer===select.writer&&pending.allocation===select.allocation,
        'no matching generation');
      assert(select.writer===select.list || (submit&&submit.seq<select.seq),'unordered selection');
    }
    const firstOf=k=>chain.find(x=>x.kind===k);
    const prior=chain.filter(x=>x.seq<read.seq);
    const details=event=>event?{seq:event.seq,deltaUs:event.us-read.us,frame:event.frame,list:event.list,writer:event.writer,build:event.build}:null;
    missing.push({hash:skip.hash,at:skip.at,read:read.kind,readSeq:read.seq,frame:read.frame,
      request:details(firstOf('request')),rehydrate:details(firstOf('rehydrate')),
      prepared:details(firstOf('prepared')),enter:details(firstOf('enter')),
      pending:details(firstOf('pending')),encoded:details(firstOf('encoded')),
      submission:details(firstOf('submitted')),priorRemoval:prior.some(x=>['removed','cancelled'].includes(x.kind)),
      nextForeign:details(firstAfter('foreign',x=>x.hash===skip.hash)),sameShaderSelection:details(select),
      selectedPending:details(pending),selectedSubmit:details(submit),
      selectedAfterRemoval:select?chain.some(x=>x.seq>read.seq&&x.seq<select.seq&&['removed','cancelled'].includes(x.kind)):null});
  }
  return {first,events:rows.length,counts,addresses:by.size,missing,unbuiltAddresses:new Set(missing.map(x=>x.at)).size,
    selectedAfterMiss:missing.filter(x=>x.sameShaderSelection).length,performanceVerdict:null};
}
