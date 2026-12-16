// Fabricated fixed v1 records only. No hardware, game logs or run receipts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeLedger,inspectLedger} from './lmb-ledger53.mjs';

const held='1:44:Held:20:101:16:12:119:51:15:98';
const drain='9:44:Drain:25:103:17:16:120:51:15:100';
const drop='10:44:Dropped:26:103:17:16:120:51:0:0';
const chain=[held,drain,drop];
const header='2026-12-16T00:00:00Z ERROR larp_gpu::heaps::ledger: Jjamppong fixed v1 source=';
function summary(rows=chain,{source='raw',focus=44,issued=10,holes=0,overflow=0,count=rows.length}={}){
 return header+source+' focus='+focus+' issued='+issued+' holes='+holes+' overflow='+overflow+
   ' count='+count+' rows=['+rows.join(',')+']';
}
function unknown(log,why){
 const r=inspectLedger(log,44);
 assert.equal(r.complete,false);
 assert(r.reasons.includes(why),r.reasons.join(','));
 assert.equal(r.chain,null);
 assert.equal(r.cpuReferenceDropped,null);
 assert.equal(r.gpuReleaseEstablished,false);
}
const tailRows=[5,6,7,8].map(n=>n+':444:Off:18:94:13:10:-:-:0:0').concat(drain,drop);
const tail=summary(tailRows,{source:'relay',focus:'tail'});

test('synthetic focused prefix uses the exact offer and sweep gates, not later samples',()=>{
 const log=[tail,summary(chain,{source:'fail'}),summary()].join('\r\n');
 const r=inspectLedger(log,44);
 assert(r.available&&r.complete&&r.cpuReferenceDropped);
 assert.equal(r.gpuReleaseEstablished,false);
 assert.deepEqual(r.reasons,[]);
 assert.deepEqual(r.chain.map(x=>x.ticket),[1,9,10]);
 assert.deepEqual(r.chain.map(x=>x.step),['Held','Drain','Dropped']);
 assert.deepEqual(r.chain[0].signal,[119,51]);
 assert.deepEqual(r.gate,{requiredSubmission:15,offerFrame:98,done:15,sweepFrame:100,presents:2});
 assert.equal(r.snapshots[0].rows[0].signal,null);
 assert.equal(inspectLedger(log,444).complete,false);
});
test('synthetic direct releases have no hold gate or GPU verdict',()=>{
 for(const step of ['Off','Nonempty','Trim','Full','Busy','Pressure','Stale']){
   const gate=['Off','Nonempty','Trim'].includes(step)?'0:0':'14:97';
   const r=inspectLedger(summary(['4:44:'+step+':20:101:16:12:-:-:'+gate,drop]),44);
   assert(r.complete&&r.cpuReferenceDropped&&!r.gpuReleaseEstablished);
   assert.equal(r.chain[0].step,step);
   assert.equal(r.gate,null);
 }
});
test('other records, tails, unfocused and unseen generations yield no verdict',()=>{
 const prior='Jjamppong fixed hold v1 accepted=67 released=66\nJjamppong tile v2 start count=32768 wrapped=13943 missed=1';
 unknown(prior,'not_recorded');
 assert.equal(inspectLedger(prior,44).available,false);
 unknown(tail,'tail_only');
 unknown(summary(chain,{focus:'tail',issued:10,holes:3}).replace('1:44:Held','5:44:Held'),'tail_only');
 unknown(summary([],{issued:0}),'generation_not_observed');
 unknown(summary([],{focus:444}),'generation_not_focused');
 unknown(summary([],{focus:'tail',issued:0}),'tail_only');
});
test('holes, a bounded prefix overflow, extra generations or a partial line cannot complete a chain',()=>{
 unknown(summary(chain,{holes:1}),'holes');
 unknown(summary(chain,{issued:1025,overflow:1}),'overflow');
 unknown(summary()+'\n'+header+'fail extra_generations=1','extra_generations');
 unknown(summary().slice(0,-1),'truncated');
 unknown(summary()+'\n'+summary().slice(0,-20),'truncated');
 unknown(summary()+'\n'+summary(chain,{holes:1}),'holes');
 assert(inspectLedger(summary(chain,{issued:1024}),44).complete);
});
test('a pending, reversed or skipped step cannot be completed from other snapshots',()=>{
 for(const prefix of [[held],[held,drain]])unknown(summary(prefix),'incomplete_steps');
 for(const invalid of [[held,drop],[drain,drop],[drop],[held,drain.replace('Drain','Busy'),drop]]){
   unknown(summary(invalid),'invalid_step_order');
 }
 unknown(summary([held,drain.replace('25:103','19:103'),drop]),'sample_regression');
 unknown(summary([held],{issued:1})+'\n'+summary(),'incomplete_steps');
 unknown(summary([held,drain.replace(':15:100',':14:100'),drop]),'drain_gate_failed');
 unknown(summary([held,drain.replace(':15:100',':15:99'),drop]),'drain_gate_failed');
 unknown(summary([held,drain.replace(':15:100',':15:97'),drop]),'drain_gate_failed');
});
test('a later conflicting tail or impossible focus set invalidates an earlier full chain',()=>{
 const more=summary([...tailRows.slice(1),'11:44:Dropped:28:106:20:19:120:51:0:0'],
    {source:'relay',focus:'tail',issued:11});
 unknown(summary()+'\n'+more,'additional_target_rows');
 unknown(summary()+'\n'+summary([],{issued:0,focus:'tail'}),'ambiguous_source');
 unknown([summary(),...[45,46,47,48].map(focus=>summary([],{focus}))].join('\n'),'extra_generations');
});
test('reject incompatible headers, focus, ticket range, ordering, count or version',()=>{
 for(const log of [
   summary(chain,{count:2}),summary(chain,{count:4}),summary(chain,{issued:9}),
   summary(chain,{issued:1026,overflow:1}),summary(chain,{overflow:1}),
   summary(chain,{holes:8}),summary(chain,{focus:0}),summary(chain,{source:'relay'}),
   summary(chain,{source:'unknown'}),summary().replace('v1 ','v2 '),
   summary().replace('issued=10','issued=9007199254740992'),
   summary().replace('1:44:Held','0:44:Held'),summary([held,drop,drain]),
   summary([held,held,drop]),summary([held,drain.replace(':44:',':444:'),drop]),
   summary([held,drain,drop.replace('10:44','1025:44')],{issued:1026,overflow:2}),
   summary([drop],{focus:'tail'}),tail.replace('5:444:Off','4:444:Off'),
   summary()+' garbage',summary()+'\n'+summary([held,drain.replace('120:51','120:52'),drop]),
   summary()+'\n'+summary([held,drop])
 ])assert.throws(()=>decodeLedger(log));
});
test('reject malformed synthetic row fields and impossible samples',()=>{
 for(const broken of [
   held.replace('Held','held'),held.replace(':20:',':-1:'),held.replace(':20:',':2e1:'),
   held.replace(':20:',':020:'),held.replace(':20:',':9007199254740992:'),
   held.replace(':119:51:',':-:51:'),held.replace(':119:51:',':119:-:'),
   held.replace(':16:12:',':16:17:'),held.replace(':15:98',':17:98'),
   held.replace(':15:98',':15:103'),held+':0',drop.replace(':0:0',':1:0'),
   drain.replace(':15:100',':17:100')
 ])assert.throws(()=>decodeLedger(summary([broken])));
 for(const generation of [0,-1,1.5,'44',2**53])assert.throws(()=>inspectLedger(summary(),generation));
});
