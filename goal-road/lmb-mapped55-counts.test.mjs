// Synthetic mapped_hold.rs::report lines only. No files, devices or game process.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mappedCounts} from './lmb-mapped55-counts.mjs';

const tile = 65536, mib = 1048576;
const zero = {groups: 0, peak_groups: 0, group_full: 0, pending: 0, bytes: 0, offered: 0,
  held: 0, ready: 0, timed: 0, flushed: 0, pressure: 0, stale: 0, shallow: 0, full: 0,
  cancelled: 0, unmapped: 0, peak: 0};
const row = data => 'Jjamppong mapped v2 ' +
  Object.entries({...zero, ...data}).map(([k, v]) => k + '=' + v).join(' ');
const log = (...rows) => rows.map(row).join('\n');
const live = {groups: 2, peak_groups: 2, pending: 4, bytes: mib + 3 * tile,
  offered: 4, held: 4, peak: mib + 3 * tile};
const drained = {peak_groups: 2, offered: 4, held: 4, ready: 2, timed: 1,
  flushed: 1, cancelled: 1, unmapped: 3, peak: live.peak};

test('unobserved, idle and bypassed are distinct from a real hold', () => {
  for (const text of [undefined, null, '', 'Jjamppong fixed hold v1 accepted=0']) {
    assert.deepEqual(mappedCounts(text), {samples: 0, first: null, last: null,
      peakGroups: 0, peakBytes: 0, active: null});
  }
  assert.throws(() => mappedCounts({}));
  const bypass = {offered: 6, pressure: 1, stale: 2, shallow: 3};
  assert.deepEqual(mappedCounts(log({}, bypass)), {samples: 2, first: zero,
    last: {...zero, ...bypass}, peakGroups: 0, peakBytes: 0, active: false});
});

test('mixed chunks, cancellations, skipped samples and complete drains preserve activity', () => {
  const stamp = '2026-12-16T03:00:00.123456Z  INFO larp_gpu::sparse::mapped_hold: ';
  const text = ['startup', stamp + row(live), 'other', row(drained)].join('\r\n');
  assert.deepEqual(mappedCounts(text), {samples: 2, first: {...zero, ...live},
    last: {...zero, ...drained}, peakGroups: 2, peakBytes: live.peak, active: true});
  assert.equal(mappedCounts(row({...drained, cancelled: 4, unmapped: 0})).active, true);
});

test('generation and byte refusals, exact token cap and lifetime counts over the cap', () => {
  const fragmented = {groups: 16, peak_groups: 16, group_full: 1, pending: 16,
    bytes: 16 * tile, offered: 17, held: 16, peak: 16 * tile};
  const full = {...fragmented, pending: 256, bytes: 256 * tile, offered: 258,
    held: 256, peak: 256 * tile, full: 1};
  const again = {...full, pending: 64, bytes: 64 * mib, offered: 323, held: 320,
    ready: 256, unmapped: 256, peak: 64 * mib, full: 2};
  assert.equal(mappedCounts(log(fragmented, full, again)).last.held, 320);
  const near = {...again, bytes: 63 * mib + tile, peak: 63 * mib + tile};
  assert.equal(mappedCounts(log(full, near)).last.full, 2);
});

test('reject truncated, repeated, reordered, unknown and unsafe fields with line number', () => {
  const s = row(live);
  for (const bad of [s.slice(0, -3) + 'x', s + ' ' + s, s + ' more=0',
    s.replace('v2', 'v1'), s.replace('ready=0 ', ''), s.replace('timed=', 'ready='),
    s.replace('timed=0 flushed=0', 'flushed=0 timed=0'),
    ...['-1', '00', '0.0', '1e4', 'NaN', '9007199254740992'].map(x => s.replace('held=4', 'held=' + x))]) {
    assert.throws(() => mappedCounts('unrelated\n' + bad), /line 2/);
  }
});

test('reject broken offer, dequeue or recheck accounting and impossible queue states', () => {
  for (const bad of [{...live, offered: 5}, {...drained, ready: 3}, {...drained, cancelled: 0},
    {...live, groups: 0}, {...live, groups: 5, peak_groups: 5}, {...live, peak_groups: 17},
    {...live, peak_groups: 1}, {...live, bytes: 5 * tile}, {...live, peak: mib},
    {...live, peak: 65 * mib}, {...drained, peak: tile + 1},
    {...live, pending: 257, bytes: 257 * tile, held: 257, offered: 257, peak: 257 * tile},
    {offered: 1, full: 1}, {offered: 1, group_full: 1}, {peak_groups: 1}, {peak: tile}]) {
    assert.throws(() => mappedCounts(row(bad)), /mapped v2 line 1/);
  }
});

test('cross-check timestamps, cumulative counters and reachable peaks between snapshots', () => {
  const stamp = '2026-12-16T00:00:00.';
  assert.throws(() => mappedCounts(stamp + '000002Z ' + row({}) + '\n' +
    stamp + '000001Z ' + row({})), /timestamp/);
  for (const pair of [[drained, live], [live, {...live, bytes: 4 * tile}],
    [live, {...live, groups: 1}], [live, {...live, peak_groups: 3}],
    [drained, {...drained, peak: 2 * mib}], [drained, {...drained, peak: mib}],
    [drained, {...drained, offered: 5, group_full: 1}], [drained, {...drained, offered: 5, full: 1}],
    [{offered: 2, pressure: 2}, {offered: 3, pressure: 1, stale: 2}]]) {
    assert.throws(() => mappedCounts(log(...pair)), /mapped v2 line 2/);
  }
});
