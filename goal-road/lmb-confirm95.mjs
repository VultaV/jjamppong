// Correlate selections with the actual queue evidence. This cannot prove
// shader execution or visual equivalence. A repeated ID is ambiguous.
import assert from 'node:assert/strict';
import {parse} from './lmb-order85.mjs';
import {parseSent} from './lmb-sent93.mjs';
import {releases95} from './lmb-defer95.mjs';
import {readFileSync} from 'node:fs';

export function priorWrites(events,submissions){
 const table=new Map();
 for(const s of submissions){
  assert.equal(s.status,0,'unconfirmed submission');
  assert(!table.has(s.list),'repeated list');
  table.set(s.list,s);
 }
 let prior=0;
 for(const e of events.filter(x=>x.kind==='selected')){
  assert.notEqual(e.writer,e.list,'intra-list case needs its own proof');
  const writer=table.get(e.writer),reader=table.get(e.list);
  assert(writer&&reader&&writer.queue===reader.queue,'unknown list or different queues');
  assert(writer.submit<reader.submit&&writer.fence<reader.fence,'need an earlier submission and fence');
  const published=events.filter(x=>x.kind==='submitted'&&x.at===e.at&&x.build===e.build&&
     x.allocation===e.allocation&&x.writer===e.writer&&x.seq<e.seq);
  assert.equal(published.length,1,'missing/ambiguous publication');
  prior++;
 }
 assert(prior>0,'no selection evidence');
 return prior;
}

export function confirm(log,firstMeasured){
 const {first,rows}=parse(log);
 assert(Number.isSafeInteger(firstMeasured)&&first+30<firstMeasured);
 const submissions=parseSent(log,first);
 const release=releases95(log,firstMeasured);
 assert(!release.counts.limit&&!release.counts.abandon&&!release.counts.external,'unexpected release path');
 assert(!log.includes('a dispatch over structures nothing has built'));
 assert(rows.every(e=>!['absent','noLatest','nonTop','foreign','conflict','wrongKind','unbuilt'].includes(e.kind)));
 const prior=priorWrites(rows,submissions);
 return {first,events:rows.length,lists:submissions.length,prior,release};
}

if(import.meta.main){
 const [file,frame,...extra]=process.argv.slice(2);
 assert(file&&/^[1-9]\d*$/.test(frame)&&!extra.length);
 console.log(JSON.stringify(confirm(readFileSync(file,'utf8'),Number(frame))));
}
