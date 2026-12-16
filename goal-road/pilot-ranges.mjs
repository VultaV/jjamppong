// Reject partial backing before taking a span or reporting a writable RT range.
import assert from 'node:assert/strict';

function patch(source, edits) {
  assert.equal(typeof source, 'string');
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  for (const [from, to] of edits) {
    const needle = from.replaceAll('\n', eol);
    const at = source.indexOf(needle);
    assert(at >= 0 && at === source.lastIndexOf(needle), 'Expected one match for ' + from.split('\n')[0]);
    source = source.slice(0, at) + to.replaceAll('\n', eol) + source.slice(at + needle.length);
  }
  return source;
}

export function ranges(sparse, rt) {
  sparse = patch(sparse, [
    ['impl Sparse {', `fn reserved_width(size: u64, chunk: u64) -> Option<u64> {
    if chunk == 0 || !chunk.is_multiple_of(TILE) {
        return None;
    }
    let width = size.max(1).checked_next_multiple_of(chunk)?;
    // Mapping coordinates are measured in tiles, even for multi-tile chunks.
    (width / TILE <= u64::from(u32::MAX)).then_some(width)
}

fn span_bounds(width: u64, chunk: u64, at: u64, len: u64) -> Option<(u32, u32)> {
    let end = at.checked_add(len.max(1))?;
    if chunk == 0 || end > width {
        return None;
    }
    Some((u32::try_from(at / chunk).ok()?, u32::try_from((end - 1) / chunk).ok()?))
}

#[test]
fn jjam_bounds_reserved_width() {
    assert_eq!(reserved_width(0, TILE), Some(TILE));
    assert_eq!(reserved_width(TILE + 1, TILE), Some(2 * TILE));
    assert_eq!(reserved_width(1, 0), None);
    assert_eq!(reserved_width(1, TILE + 1), None);
    assert_eq!(reserved_width(u64::MAX, TILE), None);
    let last = u64::from(u32::MAX) * TILE;
    assert_eq!(reserved_width(last, TILE), Some(last));
    assert_eq!(reserved_width(last, 2 * TILE), None);
}

#[test]
fn jjam_bounds_span_requires_every_byte() {
    let width = 2 * TILE;
    assert_eq!(span_bounds(width, TILE, 0, TILE), Some((0, 0)));
    assert_eq!(span_bounds(width, TILE, TILE - 1, 2), Some((0, 1)));
    assert_eq!(span_bounds(width, TILE, TILE, TILE), Some((1, 1)));
    assert_eq!(span_bounds(width, TILE, width - 1, 0), Some((1, 1)));
    assert_eq!(span_bounds(width, TILE, width, 0), None);
    assert_eq!(span_bounds(width, TILE, TILE, TILE + 1), None);
    assert_eq!(span_bounds(width, TILE, 1, u64::MAX), None);
    assert_eq!(span_bounds(width, 0, 0, 1), None);
}

impl Sparse {`],
    [`        if tier(&host.device) < class.tier() || chunk == 0 || !chunk.is_multiple_of(TILE) {
            return None;
        }
        let width = size.max(1).next_multiple_of(chunk);
        if width / chunk > u64::from(u32::MAX) {
            return None;
        }`, `        if tier(&host.device) < class.tier() {
            return None;
        }
        let width = reserved_width(size, chunk)?;`],
    [`        if at >= self.width {
            return None;
        }
        let end = (at + len.max(1)).min(self.width);
        let (first, last) = ((at / self.chunk) as u32, ((end - 1) / self.chunk) as u32);`,
     '        let (first, last) = span_bounds(self.width, self.chunk, at, len)?;'],
  ]);

  const marker = '/// The block a structure the title allocated at ';
  rt = patch(rt, [
    [marker, `fn block_range(base: u64, len: u64, width: u64, dest: u64, arena: Option<u64>) -> Option<u64> {
    // The allocator cannot grant the padding up to the resource's rounded width.
    let end = base.checked_add(len.min(width))?;
    if !(base..end).contains(&dest) {
        return None;
    }
    let range = arena.unwrap_or(if dest == base { len } else { 0 });
    (range <= end - dest).then_some(range)
}

#[test]
fn jjam_bounds_rt_block_and_arena() {
    let range = |at, handed| block_range(1024, 768, 1024, at, handed);
    assert_eq!(range(1024, None), Some(768));
    assert_eq!(range(1280, None), Some(0));
    assert_eq!(range(1280, Some(0)), Some(0));
    assert_eq!(range(1280, Some(512)), Some(512));
    assert_eq!(range(1280, Some(513)), None);
    assert_eq!(range(1024, Some(u64::MAX)), None);
    assert_eq!(range(1023, Some(1)), None);
    assert_eq!(range(1792, Some(0)), None);
    assert_eq!(block_range(1024, 768, 512, 1280, Some(257)), None);
    assert_eq!(block_range(u64::MAX - 1, 2, 2, u64::MAX - 1, Some(1)), None);
}

` + marker],
    [`    if dest >= base + block.len {
        return None;
    }
    let range = if in_arena {
        block.arena = true;
        handed
    } else if dest == base {
        block.len
    } else {
        0
    };`, `    let range = block_range(base, block.len, block.width, dest, in_arena.then_some(handed))?;
    if in_arena {
        block.arena = true;
    }`],
  ]);
  return {sparse, rt};
}
