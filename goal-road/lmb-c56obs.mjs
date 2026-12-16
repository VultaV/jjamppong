// Stage only pinned Quality source. The recorder is confined to this build.
import assert from 'node:assert/strict';
function sub(s,needle,change){
 const i=s.indexOf(needle);
 assert(i>=0&&s.lastIndexOf(needle)===i,needle);
 return s.replace(needle,()=>change);
}
export function observe(name,s){
 if(name==='list'){
   s=sub(s,'mod thin;','mod thin;\npub(crate) mod c56obs;');
   const start=s.indexOf('fn copy_owned('),end=s.indexOf('\n}\n',start);
   assert(start>0&&end>start);
   let f=s.slice(start,end);
   f=sub(f,'let n = len as usize;','c56obs::attempt();\n    let n = len as usize;');
   const pre='crate::barriers::wait(list, crate::barriers::Wait::CopyBefore);';
   f=sub(f,pre,'let c56_epoch=list.indirect_epoch();\n    let c56_pending=list.c56_pending();\n    '+pre);
   const post='crate::barriers::wait(list, crate::barriers::Wait::CopyAfter);';
   f=sub(f,post,post+'\n    c56obs::complete(list, std::sync::Arc::ptr_eq(&from,&to) || from.buffer==to.buffer, c56_epoch, c56_pending);');
   return s.slice(0,start)+f+s.slice(end);
 }
 if(name==='host'){
   for(const [line,more] of [
     ['    indirect_epoch: std::sync::atomic::AtomicU64,',
      '    pub(crate) c56_direct: std::sync::atomic::AtomicU64,\n    pub(crate) c56_pairs: std::sync::atomic::AtomicU64,'],
     ['                indirect_epoch: std::sync::atomic::AtomicU64::new(0),',
      '                c56_direct: std::sync::atomic::AtomicU64::new(0),\n                c56_pairs: std::sync::atomic::AtomicU64::new(0),'],
     ['        self.indirect_epoch.store(0, Ordering::Relaxed);',
      '        self.c56_direct.store(0, Ordering::Relaxed);\n        self.c56_pairs.store(0, Ordering::Relaxed);'],
     ['                list.layouts_submitted();\n                lists.push(Some((*list.list).clone()));','                crate::list::c56obs::submitted(list);'],
     ['impl HostList {','    pub(crate) fn c56_pending(&self)->bool { self.has_pending_barriers.load(Ordering::Relaxed) }']
   ])s=sub(s,line,line+'\n'+more);
   return s;
 }
 if(name==='list/thin'){
   const start=s.indexOf('fn translate(list: This,'),end=s.indexOf('\n}\n',start);
   assert(start>0&&end>start);
   let f=s.slice(start,end);
   const loop='    for (op, w) in commands(stream) {';
   f=sub(f,loop,'    let mut c56_prior=None;\n'+loop+'\n        let c56_previous=c56_prior.take();');
   const plain='        if run_plain(op, list, w) {';
   f=sub(f,plain,[
     '        if op==Plain::COPY_BUFFER as u64 || op==Plain::COPY_RESOURCE as u64',
     '          || op==Plain::COPY_RESOURCE_X as u64 || op==Plain::COPY_MEMORY as u64 {',
     '            let (handled,stamp)=super::c56obs::plain(c56_previous,||run_plain(op,list,w));',
     '            c56_prior=stamp;',
     '            if handled {continue;}',
     '        } else if run_plain(op, list, w) {'
   ].join('\n'));
   f=sub(f,'    (calls, closed)','    super::c56obs::calls(calls);\n    (calls, closed)');
   return s.slice(0,start)+f+s.slice(end);
 }
 assert.equal(name,'water_interval');
 for(const [needle,init] of [['self.begin = Some((now, crate::rt::water_counts()));',true],['crate::lmb_budget::report();',false]])
   s=sub(s,needle,needle+'\n        crate::list::c56obs::report('+init+');');
 return s;
}
