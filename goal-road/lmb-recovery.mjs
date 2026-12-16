// Observation only. The common failure callback can run with renderer
// locks held. Query DRED without taking resource registries or list locks.
import assert from 'node:assert/strict';
function once(s,a,b){
 const p=s.split(a);
 assert.equal(p.length,2,a);
 return p.join(b);
}
export function rawRemoval(host){
 const eol=host.includes('\r\n')?'\r\n':'\n';
 let s=host.replaceAll('\r\n','\n');
 const dump='    crate::tile_log::dump();';
 s=once(s,dump,[
    '    // Also reached from copy setup and descriptor creation. Those paths',
    '    // do not own a safe list snapshot. Never inspect registries here.',
    '    if dred_hw_on() && let Some(h) = host() {',
    '        let raw = h.removal_report(None);',
    '        tracing::error!("Jjamppong removal DRED v1{raw}");',
    '    }',
    dump].join('\n'));
 const name='    fn removal_data(&self, runs: &[&HostList]) -> String {';
 s=once(s,name,[name,
   '        self.removal_report(Some(runs))',
   '    }',
   '',
   '    // None is the raw, once-only fallback. Empty full reports and raw',
   '    // reports differ: only the former may take range registry locks.',
   '    fn removal_report(&self, context: Option<&[&HostList]>) -> String {',
   '        let runs = context.unwrap_or_default();'].join('\n'));
 const near=['                    text.push_str(&crate::shadow::near(va));',
   '                    text.push_str(&crate::descriptor::host::near_heaps(va));'].join('\n');
 s=once(s,near,'                    if context.is_some() {\n'+near.split('\n').map(v=>'    '+v).join('\n')+'\n                    }');
 return s.replaceAll('\n',eol);
}
export function largerJournal(s){
 assert.equal(s.split('Jjamppong tile v1 ').length,5);
 return once(s,'const LIMIT: usize = 4096;',[
   '// QA only. The previous ring wrapped 20789 entries before the first',
   '// world failure. 32768 rows cost 3.25 MiB plus metadata while enabled.',
   'const LIMIT: usize = 32768;'].join(s.includes('\r\n')?'\r\n':'\n')).replaceAll('Jjamppong tile v1 ','Jjamppong tile v2 ');
}
