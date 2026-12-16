// Changes on the isolated host. Each successful direct/compute timeline
// signal retains its packet classification in the queue's own bounded ring.
import assert from 'node:assert/strict';
import {sha} from './shadow-local.mjs';
export function flight40(text){
 assert.equal(sha(text),'5adaee5b5fbf36296c390560df74df8f2d29b9d1ee0ab248f1e2dabbdae2352a');
 const eol=text.includes('\r\n')?'\r\n':'\n';
 let s=text.replaceAll('\r\n','\n');
 function change(key,value){
   assert.equal(s.split(key).length,2,key);
   s=s.replace(key,()=>value);
 }
 function before(key,what){change(key,what+'\n'+key);}
 function after(key,what){change(key,key+'\n'+what);}
 function details(kind,lists='0',runs='0',ordinal='0'){
   return 'flight40::Info { kind: flight40::'+kind+', lists: '+lists+', runs: '+runs+', ordinal: '+ordinal+' }';
 }
 const signature='    fn signal(&self, submitted: &mut [u64; 2], queue: usize';
 change(signature,signature+', info: flight40::Info');
 before('        self.signalled[queue].store(value, Ordering::Release);','        flight40::note(self, queue, value, info);');
 before('        COPY_WAITS[1].fetch_add(1, Ordering::Relaxed);','        flight40::copy(queue, value);');
 before('        crate::queues::waited(queue, why);','        flight40::other(queue, value);');
 const graphics='self.signal(submitted, crate::queues::GRAPHICS';
 change('let value = '+graphics+')?;', 'let value = '+graphics+', '+details('READBACK','1')+')?;');
 change('match '+graphics+') {','match '+graphics+', '+details('UPLOAD')+') {');
 const head=name=>'    fn '+name+'(\n        &self,\n        submitted: &mut [u64; 2],\n        queue: usize,\n        lists: &[Option<ID3D12CommandList>],';
 after(head('send_lists'),'        info: flight40::Info,');
 after(head('send_groups'),'        runs: usize,');
 change('        self.signal(submitted, queue)\n    }','        self.signal(submitted, queue, info)\n    }');
 const mark='marks.push(self.signal(submitted, queue)?);';
 for(const [label,prior,n] of [['INTERMEDIATE','unsafe { crate::residency::execute(&self.queues[queue], &lists[a..b]) };','b - a'],['EMPTY','GroupAction::SignalEmpty => {','0']]){
   const prefix=prior+'\n                    ';
   change(prefix+mark,prefix+'marks.push(self.signal(submitted, queue, '+details(label,n,'runs','marks.len() as u64')+')?);');
 }
 const tail='self.send_lists(submitted, queue, &lists[start..]';
 change(tail+')?',tail+', '+details('TAIL','lists.len() - start','runs','marks.len() as u64')+')?');
 const sync='self.send_lists(&mut submitted, crate::queues::GRAPHICS, group';
 change(sync+').and_then',sync+', '+details('SYNC','group.len()','runs.len()')+').and_then');
 change('self.send_groups(&mut submitted, queue, &lists, &ends)','self.send_groups(&mut submitted, queue, &lists, runs.len(), &ends)');
 after('    tracing::warn!("{}", jjam_relay_line(queue, target, done, sent, started(), finished()));',
   '    if queue < 2 { flight40::slow(host, queue, target, "slow"); }');
 after('        self.frames += 1;', '        flight40::boot();');
 return (s+'\nmod flight40;\n').replaceAll('\n',eol);
}
