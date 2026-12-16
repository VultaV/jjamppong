import assert from 'node:assert/strict';
import {ranges} from './pilot-ranges.mjs';

function edit(s){
 const eol=s.includes('\r\n')?'\r\n':'\n';
 s=s.replaceAll('\r\n','\n');
 const apply=(needle,replacement)=>{
   const parts=s.split(needle);
   assert.equal(parts.length,2,needle);
   s=parts.join(replacement);
 };
 return {apply,after:(at,extra)=>apply(at,at+'\n'+extra),before:(at,extra)=>apply(at,extra+'\n'+at),
   finish:()=>s.replaceAll('\n',eol)};
}

export function traceTiles({heaps,host,sparse,rt}){
 const r=ranges(sparse,rt);
 const h=edit(heaps),s=edit(r.sparse),t=edit(r.rt),o=edit(host);
 h.after('struct Heap {','    generation: u64,');
 h.apply('fn heap_name(kind: Kind, size: u64) -> String {','fn next_generation() -> u64 {');
 h.apply('    let generation = NEXT.fetch_add(1, Ordering::Relaxed);',
    '    NEXT.fetch_add(1, Ordering::Relaxed)\n}\n\nfn heap_name(kind: Kind, size: u64, generation: u64) -> String {');
 h.apply('let name = heap_name(kind, size);','let name = heap_name(kind, size, next_generation());');
 h.apply('    crate::host::name(&heap, || heap_name(kind, size));',
    '    let generation = next_generation();\n    crate::host::name(&heap, || heap_name(kind, size, generation));');
 h.apply('let made = Heap { heap: heap.clone(), size,','let made = Heap { generation, heap: heap.clone(), size,');
 // Carry generation inside the pool lock. No additional lock or driver calls per piece.
 for(const f of ['take_with_policy','grow']){
   const begin='fn '+f+'(device: &ID3D12Device, kind: Kind, len: u64'+(f==='grow'?'':', grow_allowed: bool')+') -> Option<(ID3D12Heap, usize, u64)>';
   h.apply(begin,begin.replace('usize, u64','usize, u64, u64'));
 }
 h.apply('    take_with_policy(device, kind, len, true)','    take_with_policy(device, kind, len, true).map(|(h, slot, offset, _)| (h, slot, offset))');
 h.apply('let result = (h.heap.clone(), i, at);','let result = (h.heap.clone(), i, at, h.generation);');
 h.apply('Some((heap, number, 0))','Some((heap, number, 0, generation))');
 h.before('        crate::hostmem::heap_of_pieces_gone(kind.place(), h.size);',`        if kind == Kind::CardTilesFixed {
            crate::tile_log::note(crate::tile_log::Event::Released, [h.generation, 0, 0, h.size], 0, 0, 0);
        }`);
 h.after('pub(crate) struct Tiles {','    generation: u64,');
 h.after('impl Tiles {',`    pub(crate) fn note(&self, event: crate::tile_log::Event, id: u64, c: u32, class: usize) {
        if self.kind == Kind::CardTilesFixed {
            let key = [self.generation, self.number as u64, self.at, self.len];
            crate::tile_log::note(event, key, id, c, class);
        }
    }
`);
 h.before('        crate::hostmem::piece_back(self.pool, self.kind.place(), self.len);',
    '        self.note(crate::tile_log::Event::Returned, 0, 0, 0);');
 h.apply('let (kind, (heap, number, at)) = allocation?;', 'let (kind, (heap, number, at, generation)) = allocation?;');
 h.apply('Some(Tiles { heap, number, at, len, kind, pool })','Some(Tiles { generation, heap, number, at, len, kind, pool })');
 s.before('                k.users += 1;',`                if k.users == 0 {
                    k.tiles.note(crate::tile_log::Event::Reuse, self.id, c, self.class as usize);
                }`);
 s.before('                    entry.chunks.insert(c, Chunk { users: 1, tiles, mapped: false, idle_at: None });',
    '                    tiles.note(crate::tile_log::Event::Take, self.id, c, self.class as usize);');
 s.apply('            entry.chunks.retain(|_, k| k.mapped);',`            entry.chunks.retain(|&c, k| {
                if !k.mapped {
                    k.tiles.note(crate::tile_log::Event::Abandoned, self.id, c, self.class as usize);
                }
                k.mapped
            });`);
 s.before('            k.idle_at = Some(now);','            k.tiles.note(crate::tile_log::Event::Idle, id, c, entry.class as usize);');
 s.before('            entry.chunks.remove(&c);','            k.tiles.note(crate::tile_log::Event::Cancel, id, c, entry.class as usize);');
 s.after('            k.mapped = true;','            k.tiles.note(crate::tile_log::Event::MapPlan, id, c, e.class as usize);');
 s.before('            if early { batch.accepted(e.chunk); }',`            let reason = if early { crate::tile_log::Event::EarlyNull } else { crate::tile_log::Event::IdleNull };
            k.tiles.note(reason, id, c, e.class as usize);`);
 s.after('            for (c, k) in e.chunks {','                k.tiles.note(crate::tile_log::Event::DeadNull, id, c, class);');
 s.after('        host.tiles_send(true, |queue| update(queue, &mut unmaps));',
   '        crate::tile_log::note(crate::tile_log::Event::NullSent, [0; 4], 0, 0, 0);');
 s.after('        host.tiles_send(false, |queue| update(queue, &mut maps));',
   '        crate::tile_log::note(crate::tile_log::Event::MapSent, [0; 4], 0, 0, 0);');
 o.after('    tracing::error!("device removal: {}", removal_context());','    crate::tile_log::dump();');
 // Inspect ambiguity under the existing MAP write lock, without new ownership.
 t.before('    fn readers(&self) -> impl Iterator<Item = &Arc<Generation<T>>> {',`    // An earlier same-list write runs first. Otherwise a foreign writer
    // can still be cancelled. A submitted source is needed as the fallback.
    fn refit_candidates_agree(&self, list: u64, same: impl Fn(&T, &T) -> bool) -> bool {
        let Some(latest) = self.latest() else { return false };
        if self.pending.last().is_some_and(|p| p.list == list && p.build == latest.build) {
            return true;
        }
        let Some(anchor) = self.for_list(list) else { return false };
        let agrees = |g: &Arc<Generation<T>>| g.allocation == latest.allocation && same(&g.data, &latest.data);
        agrees(anchor) && self.pending.iter().filter(|p| p.list != list).all(agrees)
    }
`);
 t.before('    fn readers(&self) -> impl Iterator<Item = &Arc<Generation<T>>> {','    #[inline]');
 t.after('    use super::{COPY_ACCESS, CopyAccess, CopySource, Generation, ListAccess, Versions, copy_plan};',`
    #[test]
    fn jjam_refit_foreign_writer_can_be_cancelled() {
        let mut v = Versions::new();
        let a = v.record_on((128, 1), false, 1);
        v.submit(&a, false).unwrap();
        let b = v.record_on((64, 2), false, 2);
        assert!(v.refit_candidates_agree(2, PartialEq::eq));
        assert!(!v.refit_candidates_agree(3, PartialEq::eq));
        assert_eq!(v.latest().unwrap().data, (64, 2));
        v.take_pending(&b).unwrap();
        assert_eq!(v.latest().unwrap().data, (128, 1));
        assert!(v.refit_candidates_agree(3, PartialEq::eq));
        v.record_on((128, 1), false, 4);
        assert!(v.refit_candidates_agree(3, PartialEq::eq));
        v.record_on((128, 1), true, 5);
        assert!(!v.refit_candidates_agree(3, PartialEq::eq));
    }
    #[test]
    fn jjam_refit_no_foreign_only_anchor() {
        let mut v = Versions::new();
        v.record_on(64, false, 1);
        assert!(!v.refit_candidates_agree(2, PartialEq::eq));
        assert!(v.refit_candidates_agree(1, PartialEq::eq));
    }`);
 t.after(`            if m.get(&job.dest).map(|s| s.build) != previous.as_ref().map(|s| s.build) {
                continue;
            }`,`            if updating && let Some(v) = m.get(&job.dest)
                && !v.pending.is_empty() && !v.refit_candidates_agree(l.id(), |a, b| {
                    a.gpu == b.gpu && a.size == b.size && a.update_source() == b.update_source()
                })
            {
                // This is a recording-time observation. It does not prove that
                // the list ran or that the speculative writer was cancelled.
                let (buffer, chunk, _) = v.span.as_ref().map_or((0, 0, 0), |s| s.chunks());
                let writer = [v.build, v.list, l.id(), v.size];
                crate::tile_log::note(crate::tile_log::Event::RefitConflict, writer, buffer, chunk, 1);
            }`);
 return {heaps:h.finish(),sparse:s.finish(),rt:t.finish(),host:o.finish()};
}
