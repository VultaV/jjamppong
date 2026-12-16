// Observe the title's original enhanced-barrier entry, before host remapping.
// Both Water variants have the same implementation. Fail closed on drift.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export function patchDiscard(barriersSource) {
  assert.equal(typeof barriersSource, 'string');
  assert(!barriersSource.includes('crate::lmb_discard::'), 'duplicate LMB discard hook');
  const sourceHash = createHash('sha256').update(barriersSource).digest('hex');
  assert.equal(sourceHash, '4ae66fe7ba53e730c503d0bac85600b6c0520305300ec86d23ea918fabb0fee7',
    'unreviewed Water barriers.rs');
  const anchor = [
    '        if copy.rest().is_some() {',
    '            return;',
    '        }',
    '        let depth_unordered = crate::resource::depth_and_unordered(resource);',
  ].join('\n');
  const parts = barriersSource.split(anchor);
  assert.equal(parts.length, 2, 'expected exactly one title texture barrier site');
  const hook = [
    '        if r.layout[0] == LAYOUT_UNDEFINED && r.flags & BARRIER_FLAG_DISCARD != 0',
    '            && r.layout[1] != LAYOUT_UNDEFINED && crate::lmb_discard::enabled()',
    '        {',
    '            crate::lmb_discard::observe(r.layout[1], r.sub, copy.flags(), copy.shape(), depth_unordered);',
    '        }',
  ].join('\n');
  return parts[0] + anchor + '\n' + hook + parts[1];
}
