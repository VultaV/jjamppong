// Only correlate successful physical list submissions. A skipped dispatch did not run.
import assert from 'node:assert/strict';
const whole=n=>{const x=Number(n);assert(Number.isSafeInteger(x)&&x>=0);return x};
const hex=n=>BigInt(n).toString(16).padStart(16,'0');
export function parseSent(log,first) {
 const found=log.split(/\r?\n/).filter(x=>x.includes('JJAM93 ')).map(line=>{
  const m=/^(\S+Z)\s+INFO\s+larp_gpu::host::sent93: JJAM93 (.*)$/.exec(line);
  assert(m&&Number.isFinite(Date.parse(m[1])),'malformed or failed submission');return m[2];
 });
 const head=/^start first=(\d+) span=10 tail=20 count=(\d+) active=0$/.exec(found[0]);
 assert(head&&whole(head[1])===first&&first>0,'missing or unclosed journal');
 const n=whole(head[2]),rows=[],seen=new Set(),slots=new Set();
 assert(n>0&&n<=8192&&found.length===2+Math.ceil(n/16));
 assert.equal(found.at(-1),'end count='+n+' overflow=0');
 for(const [i,line] of found.slice(1,-1).entries()){
  const prefix='part='+i+' rows=';
  assert(line.startsWith(prefix),'part ordering');
  const src=line.slice(prefix.length);
  assert(/^\[\[\d+(, \d+){9}\](, \[\d+(, \d+){9}\]){0,15}\]$/.test(src),'invalid row');
  const batch=JSON.parse(src.replace(/\d+/g,'"$&"'));
  assert.equal(batch.length,Math.min(n-rows.length,16));
  for(const r of batch){
   assert(r.every(k=>BigInt(k)<=0xffffffffffffffffn));
   const [us,frame,submit,queue,run,,native,,status,late]=r.map((x,i)=>i===5||i===7?hex(x):whole(x));
   const list=hex(r[5]),fence=hex(r[7]);
   assert(frame>=first&&queue<=1&&late<=1&&status<=5&&BigInt(r[5])>0n);
   assert.equal(status===0,BigInt(r[7])!==0n);
   if(status===0)assert(native>0);
   if([1,2,3].includes(status))assert.equal(native,0);
   const key=queue+'/'+submit+'/'+run;
   assert(!seen.has(key),'duplicate run');seen.add(key);
   if(status===0){
    const k=queue+'/'+submit+'/'+native;
    assert(!slots.has(k),'duplicate native slot');slots.add(k);
   }
   rows.push({us,frame,submit,queue,run,list,native,fence,status,late});
  }
 }
 return rows;
}

export function correlate(profile,rows){
 const lists=new Map(),events=profile.rows;
 const ids=new Set(events.flatMap(e=>[e.list,e.writer]));
 for(const row of rows){
  assert(ids.has(row.list),'unrelated list');
  if(!lists.has(row.list))lists.set(row.list,[]);
  lists.get(row.list).push(row);
 }
 const refs=id=>lists.get(id)??[];
 const cases=[];
 for(const event of events.filter(x=>x.kind==='unbuilt')){
  const at=event.at,chain=events.filter(x=>x.at===at);
  const read=chain.findLast(x=>x.seq<event.seq&&x.list===event.list&&x.thread===event.thread&&x.hash===event.hash);
  assert(read&&['absent','noLatest','nonTop'].includes(read.kind));
  const pending=chain.find(x=>x.kind==='pending'&&x.seq>read.seq);
  const generation=pending?chain.filter(x=>x.build===pending.build&&x.writer===pending.writer):[];
  // 'encoded' rows have no build owner in the CPU journal. Match only an
  // unambiguous encode between publication and submit for the same list.
  const submits=generation.filter(x=>x.kind==='submitted'&&x.seq>pending.seq);
  const writes=pending?chain.filter(x=>x.kind==='encoded'&&x.list===pending.writer&&x.seq>pending.seq&&x.seq<submits[0]?.seq):[];
  const exclusive=pending&&chain.filter(x=>x.kind==='pending'&&x.writer===pending.writer&&x.seq<submits[0]?.seq&&x.seq>=pending.seq).length===1;
  const readers=refs(read.list),writers=pending?refs(pending.writer):[];
  let order='unknown';
  const a=readers[0],b=writers[0];
  if(!pending||!exclusive||submits.length!==1||writes.length!==1||generation.some(x=>x.kind==='cancelled'))order='ambiguous-generation';
  else if(!a||!b)order='missing-list';
  else if(readers.length!==1||writers.length!==1)order='repeated-list';
  else if(a.status!==0||b.status!==0)order='unsent-or-unconfirmed';
  else if(a.queue!==b.queue)order='cross-queue';
  else if(a.list===b.list)order='same-list';
  else{
   const ahead=b.submit<a.submit||(b.submit===a.submit&&b.native<a.native);
   if(ahead?b.fence>a.fence:a.fence>b.fence)order='inconsistent-fence';
   else order=(ahead?'writer':'reader')+'-first-'+(a.submit===b.submit?'same-submit':'separate');
  }
  cases.push({at,hash:read.hash,readSeq:read.seq,reader:read.list,writer:pending?.writer??null,order,readers,writers});
 }
 const count=values=>Object.fromEntries([...new Set(values)].sort().map(v=>[v,values.filter(x=>x===v).length]));
 return {first:profile.first,records:rows.length,uniqueLists:lists.size,status:count(rows.map(r=>r.status)),
   queues:count(rows.map(r=>r.queue)),counts:count(cases.map(x=>x.order)),cases,
   scope:'Host queue issue order of containing lists versus first subsequently registered writer. No inference of GPU completion, correctness of title dependencies or execution of omitted dispatches.'};
}
