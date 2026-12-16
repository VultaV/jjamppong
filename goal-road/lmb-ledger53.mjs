// Offline reader for heaps/ledger.rs. A ticket is reserved before the row
// is sampled. Ticket order across different generations is not a clock.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const capacity=1024;
const direct=['Busy','Full','Pressure','Stale','Off','Nonempty','Trim'];
const steps=new Set([...direct,'Held','Drain','Dropped']);
const marker='Jjamppong fixed v';
const header=/^Jjamppong fixed v1 source=(raw|fail|relay) focus=(tail|\d+) issued=(\d+) holes=(\d+) overflow=(\d+) count=(\d+) rows=\[([^\]]*)\]$/;

function uint(value){
 assert(/^(0|[1-9]\d*)$/.test(value)&&Number.isSafeInteger(Number(value)),'invalid or unsafe ledger integer');
 return Number(value);
}
function positive(value){
 const n=uint(value);
 assert(n>0,'expected a positive ledger integer');
 return n;
}
function parseRow(text){
 const fields=text.split(':');
 assert.equal(fields.length,11,'invalid fixed v1 row width');
 const [ticket,generation,step,us,frame,started,finished,a,b,x,y]=fields;
 assert(steps.has(step),'unknown fixed v1 step');
 const signal=a==='-'&&b==='-'?null:[uint(a),uint(b)];
 const gate=[uint(x),uint(y)];
 const r={ticket:positive(ticket),generation:positive(generation),step,
   us:uint(us),frame:uint(frame),started:uint(started),finished:uint(finished),signal,gate};
 assert(r.finished<=r.started,'finished exceeds started');
 if(['Trim','Nonempty','Off','Dropped'].includes(step)){
   assert.deepEqual(gate,[0,0],'unexpected gate for direct release or drop');
 }else{
   // The gate was sampled before mark(). The Signal pair is independent.
   assert(gate[0]<=(step==='Drain'?r.finished:r.started)&&gate[1]<=r.frame,'future gate');
 }
 return r;
}

function snapshot(match,line){
 const [,source,key,i,h,o,c,body]=match;
 const focus=key==='tail'?key:positive(key);
 assert(source!=='relay'||focus==='tail','relay emits only tail');
 const [issued,holes,overflow,count]=[i,h,o,c].map(uint);
 const n=Math.min(issued,capacity);
 assert.equal(overflow,issued-n,'wrong overflow');
 assert(holes<=n&&count<=n-holes,'impossible publication counts');
 const rows=body===''?[]:body.split(',').map(parseRow);
 assert.equal(rows.length,count,'row count mismatch');
 // A tail examines the last six reserved slots and skips holes without
 // backfilling. A numeric focus instead selects the whole saved prefix.
 const first=focus==='tail'?Math.max(1,n-5):1;
 if(focus==='tail')assert(Math.min(n,6)-count<=holes,'missing tail tickets');
 let previous=first-1;
 for(const r of rows){
   assert(r.ticket>previous&&r.ticket<=n,'duplicate, unordered or out-of-range ticket');
   assert(focus==='tail'||r.generation===focus,'generation outside focus');
   previous=r.ticket;
 }
 return {line,source,focus,issued,holes,overflow,count,rows};
}

export function decodeLedger(log){
 assert.equal(typeof log,'string');
 const snapshots=[],truncated=[],extraGenerations=[],tickets=new Map();
 for(const [index,raw] of log.split(/\r?\n/).entries()){
   const start=raw.indexOf(marker);
   if(start<0)continue;
   const text=raw.slice(start),line=index+1;
   const extra=/^Jjamppong fixed v1 source=(raw|fail) extra_generations=1$/.exec(text);
   if(extra){extraGenerations.push({source:extra[1],line});continue;}
   if(text.startsWith('Jjamppong fixed v1 ')&&!text.includes(']')){
     truncated.push(line);
     continue;
   }
   const match=header.exec(text);
   assert(match,'malformed or unsupported fixed ledger at line '+line);
   const s=snapshot(match,line);
   for(const row of s.rows){
     if(tickets.has(row.ticket))assert.deepEqual(tickets.get(row.ticket),row,'conflicting ticket contents');
     tickets.set(row.ticket,row);
   }
   snapshots.push(s);
 }
 // Once published, a ticket cannot change. A snapshot without holes
 // must contain every matching ticket known to be within its issued range.
 for(const s of snapshots){
   if(s.holes)continue;
   const n=Math.min(s.issued,capacity);
   for(const row of tickets.values()){
     if(row.ticket>n||(s.focus==='tail'?row.ticket<=n-6:row.generation!==s.focus))continue;
     assert(s.rows.some(x=>x.ticket===row.ticket),'missing previously observed ticket');
   }
 }
 return {snapshots,truncated,extraGenerations};
}

function sequence(rows){
 if(!rows.length)return 'generation_not_observed';
 const first=rows[0];
 const expected=first.step==='Held'?['Held','Drain','Dropped']:
   direct.includes(first.step)?[first.step,'Dropped']:[];
 for(const [i,r] of rows.entries()){
   if(r.step!==expected[i])return 'invalid_step_order';
   if(i&&['us','frame','started','finished'].some(k=>r[k]<rows[i-1][k]))return 'sample_regression';
   if(r.step==='Drain'){
     // release_delay::ready compares the actual sweep inputs to the
     // original offer inputs. Later mark() samples cannot satisfy this gate.
     if(r.gate[0]<first.gate[0]||r.gate[1]-first.gate[1]<2)return 'drain_gate_failed';
   }
 }
 return rows.length===expected.length?null:'incomplete_steps';
}

// A complete result describes only the pool's CPU-side decision and drop.
// Never splice a tail or a second snapshot into a truncated sequence.
export function inspectLedger(log,generation){
 assert(Number.isSafeInteger(generation)&&generation>0,'invalid target generation');
 const decoded=decodeLedger(log),{snapshots,truncated,extraGenerations}=decoded;
 const available=Boolean(snapshots.length||truncated.length||extraGenerations.length);
 const focused=snapshots.filter(s=>s.focus===generation);
 const reasons=new Set();
 if(!available)reasons.add('not_recorded');
 if(truncated.length)reasons.add('truncated');
 if(extraGenerations.length)reasons.add('extra_generations');
 for(const source of ['raw','fail']){
   const keys=new Set(snapshots.filter(s=>s.source===source).map(s=>s.focus));
   if(keys.size>4)reasons.add('extra_generations');
   if(keys.has('tail')&&keys.size>1)reasons.add('ambiguous_source');
 }
 if(snapshots.some(s=>s.holes))reasons.add('holes');
 if(snapshots.some(s=>s.overflow))reasons.add('overflow');
 if(snapshots.length&&!focused.length)
   reasons.add(snapshots.every(s=>s.focus==='tail')?'tail_only':'generation_not_focused');
 for(const s of focused){
   const problem=sequence(s.rows);
   if(problem)reasons.add(problem);
 }
 // A later tail cannot replace a focused record. A new ticket for the
 // target after a complete CPU chain also contradicts that chain.
 if(focused.length){
   const ids=new Set(focused[0].rows.map(r=>r.ticket));
   if(snapshots.some(s=>s.rows.some(r=>r.generation===generation&&!ids.has(r.ticket))))
     reasons.add('additional_target_rows');
 }
 const complete=focused.length>0&&reasons.size===0;
 const chain=complete?focused[0].rows:null;
 const drain=chain?.find(x=>x.step==='Drain');
 const gate=drain?{requiredSubmission:chain[0].gate[0],offerFrame:chain[0].gate[1],
   done:drain.gate[0],sweepFrame:drain.gate[1],presents:drain.gate[1]-chain[0].gate[1]}:null;
 return {available,generation,complete,reasons:[...reasons],...decoded,chain,gate,
   cpuReferenceDropped:complete?true:null,gpuReleaseEstablished:false,
   limits:'Dropped refers only to the pool CPU reference. Other COM owners may remain. Signal samples and the sweep gate do not establish GPU completion, memory release or the cause of a fault.'};
}

if(import.meta.main){
 const [path,generation,...rest]=process.argv.slice(2);
 assert(path&&!rest.length,'expected a log file and a positive generation');
 const result=inspectLedger(readFileSync(path,'utf8'),positive(generation));
 console.log(JSON.stringify(result,null,2));
}
