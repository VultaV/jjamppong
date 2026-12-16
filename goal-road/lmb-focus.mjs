import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const snippet=name=>readFileSync(new URL('./lmb-'+name+'.rs',import.meta.url),'utf8').trim().replaceAll('\r\n','\n');
function editor(text){
 const eol=text.includes('\r\n')?'\r\n':'\n';
 let s=text.replaceAll('\r\n','\n');
 return {once(a,b,n=1){
   const pieces=s.split(a);
   assert.equal(pieces.length,n+1,a);
   s=pieces.join(b);
 },done(extra=''){return (s+extra).replaceAll('\n',eol);}};
}
export function hostMap(text){
 const h=editor(text);
 h.once('// Allocate the padded locks directly on the heap (256 KiB at most).',
   '// Padded host locks use up to 256 KiB by default or 1 MiB for opt-in large heaps.');
 h.once('pub(crate) struct Striped {',snippet('host-map')+'\n\npub(crate) struct Striped {\n    map: HostMap,');
 h.once('        Self::with_stripes(count, striped)',[
    '        if striped && count > STRIPES {',
    '            static POLICY: OnceLock<Option<String>> = OnceLock::new();',
    '            let option = POLICY.get_or_init(|| std::env::var("JJAM_LMB_HOST_MAP").ok());',
    '            let map = HostMap::choose(count, option.as_deref());',
    '            if map != HostMap::Low {',
    '                tracing::info!(count, locks = map.capacity(count), ?map, "Jjamppong LMB host stripes v1");',
    '                return Self::with_map(count, map);',
    '            }',
    '        }',
    '        Self::with_stripes(count, striped)'].join('\n'));
 h.once(['            Self::Striped(Box::new(Striped {',
         '                locks: (0..count.min(STRIPES)).map(|_| Stripe(Mutex::new(()))).collect(),',
         '                keys: (0..count).map(|_| AtomicU64::new(0)).collect(),',
         '            }))'].join('\n'),'            Self::with_map(count, HostMap::Low)');
 const at='    pub(crate) fn lock(&self, index: u32) -> MadeSlot<\'_> {';
 h.once(at,['    fn with_map(count: usize, map: HostMap) -> Self {',
    '        Self::Striped(Box::new(Striped {',
    '            map,',
    '            locks: (0..map.capacity(count)).map(|_| Stripe(Mutex::new(()))).collect(),',
    '            keys: (0..count).map(|_| AtomicU64::new(0)).collect(),',
    '        }))',
    '    }','',at].join('\n'));
 h.once('table.locks[index % STRIPES]', 'table.locks[table.map.slot(index as u32)]',2);
 return h.done();
}

export function scope(text){
 const h=editor(text);
 // Reference: LMB 42e1644 barriers.rs side/sanitize_pair. Only change
 // pre-existing texture remaps. Do not expand the set of copied layouts.
 h.once('    let with_copy = |sync: u32| if sync & SYNC_ALL != 0 || sync == SYNC_NONE { sync } else { sync | SYNC_COPY };',
  ['    // A split marker identifies one half of a matched transition. Never',
   '    // turn it into a stage mask when widening reads for host copies.',
   '    let sync = if sync & SYNC_SPLIT != 0 { SYNC_SPLIT } else { sync };',
   '    let with_copy = |sync: u32| if sync == SYNC_SPLIT || sync & SYNC_ALL != 0 || sync == SYNC_NONE { sync } else { sync | SYNC_COPY };'].join('\n'));
 const line='        LAYOUT_DISPLAYED => (LAYOUT_COMMON, ACCESS_COMMON, SYNC_ALL),';
 h.once(line,['        LAYOUT_DISPLAYED if access == ACCESS_NO_ACCESS => (LAYOUT_COMMON, access, sync),',
              '        LAYOUT_DISPLAYED if sync == SYNC_SPLIT => (LAYOUT_COMMON, ACCESS_COMMON, SYNC_SPLIT),',line].join('\n'));
 const compute='fn compute_sync(sync: u32) -> u32 {';
 h.once(compute,compute+'\n    if sync & SYNC_SPLIT != 0 { return SYNC_SPLIT; }');
 return h.done('\n'+snippet('scope-tests')+'\n');
}
