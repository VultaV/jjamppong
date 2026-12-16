// Offline accounting for bound-55 mapped_hold.rs::report. SPARSE.try_lock()
// can skip a snapshot. ready/timed/flushed include cancellations. "unmapped"
// counts tokens rechecked for a CPU-side NULL mapping, not GPU completion.
import assert from 'node:assert/strict';

const tile = 65536, large = 1048576, capacity = 256, groups = 16, limit = 64 * large;
const fields = ['groups', 'peak_groups', 'group_full', 'pending', 'bytes', 'offered',
  'held', 'ready', 'timed', 'flushed', 'pressure', 'stale', 'shallow', 'full',
  'cancelled', 'unmapped', 'peak'];
const counters = fields.filter(k => !['groups', 'pending', 'bytes'].includes(k));
const record = new RegExp('^Jjamppong mapped v2 ' +
  fields.map(k => k + '=(0|[1-9][0-9]*)').join(' ') + '$');
const zero = Object.fromEntries(fields.map(k => [k, 0]));
const largeCount = r => (r.bytes - r.pending * tile) / (large - tile);

function checkRow(r, prev, line) {
  const check = (ok, reason) => assert(ok, 'mapped v2 line ' + line + ': ' + reason);
  for (const k of fields) check(Number.isSafeInteger(r[k]), 'unsafe ' + k);
  for (const k of counters) check(r[k] >= prev[k], 'decreasing ' + k);
  check(r.offered === r.held + r.pressure + r.stale + r.shallow + r.full + r.group_full,
    'offer balance');
  check(r.held - r.pending === r.ready + r.timed + r.flushed, 'queue balance');
  check(r.held - r.pending === r.unmapped + r.cancelled, 'recheck balance');
  check(r.pending <= capacity && r.groups <= r.pending && (r.groups === 0) === (r.pending === 0),
    'pending or group count');
  check(r.groups <= r.peak_groups && r.peak_groups <= groups && (r.peak_groups > 0) === (r.held > 0),
    'group peak');
  const big = largeCount(r), before = largeCount(prev);
  check(Number.isInteger(big) && big >= 0 && big <= r.pending, 'invalid chunk sizes');
  check(r.peak >= r.bytes && r.peak <= limit && r.peak % tile === 0 &&
    r.peak >= r.peak_groups * tile && (r.peak > 0) === (r.held > 0), 'byte peak');

  const added = r.held - prev.held;
  const removed = (r.cancelled - prev.cancelled) + (r.unmapped - prev.unmapped);
  check(big - before <= added && before - big <= removed, 'impossible chunk transition');
  // Any intermediate high-water mark must be reachable from both snapshots.
  const maxGroups = Math.min(prev.groups + added, r.groups + removed);
  check(maxGroups >= r.groups && maxGroups >= prev.groups, 'impossible group transition');
  if (r.peak_groups > prev.peak_groups) check(r.peak_groups <= maxGroups, 'unreachable group peak');
  if (r.group_full > prev.group_full) {
    check(r.peak_groups === groups && maxGroups >= groups, 'unreachable group refusal');
  }
  const maxPending = Math.min(capacity, prev.pending + added);
  const maxBytes = Math.min(prev.bytes + Math.min(capacity, added) * large,
    r.bytes + Math.min(capacity, removed) * large, r.peak);
  if (r.peak > prev.peak) {
    // A peak may occur entirely between reports. Each chunk is 1 or 16 tiles.
    const minChunks = Math.floor(r.peak / large) + (r.peak % large) / tile;
    check(minChunks <= maxPending && r.peak <= maxBytes, 'unreachable byte peak');
  }
  // Capacity is checked before heap generations. A 1 MiB request can fail
  // with less than 1 MiB free even when the queue holds fewer than 256 tokens.
  if (r.full > prev.full) {
    check((maxPending === capacity && maxBytes >= capacity * tile) || maxBytes > limit - large,
      'unreachable capacity refusal');
  }
}

/** first/last are raw counter snapshots. active means a hold was observed
 * at least once, including holds already cancelled or drained by that point. */
export function mappedCounts(log) {
  if (log == null) log = '';
  assert.equal(typeof log, 'string', 'expected log text');
  let samples = 0, first = null, last = null, utc = null;
  for (const [index, raw] of log.split(/\r?\n/).entries()) {
    const offset = raw.search(/Jjamppong\s+mapped/i);
    if (offset < 0) continue;
    const line = index + 1;
    const match = record.exec(raw.slice(offset).trimEnd());
    assert(match, 'malformed mapped v2 line ' + line);
    // Accept bare diagnostics too. Keep sub-millisecond ordering for tracing UTC.
    const stamp = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z\s/.exec(raw);
    if (stamp) {
      const time = stamp[1] + '.' + (stamp[2] ?? '').padEnd(9, '0');
      assert(Number.isFinite(Date.parse(stamp[1] + 'Z')) && (utc === null || time >= utc),
        'invalid timestamp at mapped v2 line ' + line);
      utc = time;
    }
    const row = Object.fromEntries(fields.map((k, i) => [k, Number(match[i + 1])]));
    checkRow(row, last ?? zero, line);
    first ??= row;
    last = row;
    samples++;
  }
  return {samples, first, last, peakGroups: last?.peak_groups ?? 0, peakBytes: last?.peak ?? 0,
    active: last === null ? null : last.held > 0};
}
