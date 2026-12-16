// Offline telemetry. This does not authorize a benchmark, infer image quality
// or count GPU work. One warning per program, deltas for table sites,
// cumulative explicit owner snapshots, separate shadow command drains.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseWater} from './water-log.mjs';
import {minuteEnd} from './pilot-lows.mjs';

const sum = a => a.reduce((s, x) => s + x, 0);
function numbers(strings) {
  const values = strings.map(Number);
  assert(values.every(x => Number.isSafeInteger(x) && x >= 0), 'invalid counter');
  return values;
}
function marker(line, pattern) {
  const match = pattern.exec(line);
  assert(match && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(match[1])
    && Number.isFinite(Date.parse(match[1])), 'malformed RT or camera marker');
  return match.slice(1);
}

// Camera intervals are indexed by the Present that *ends* each interval.
function camera(events, values) {
  assert.deepEqual(events.map(e => e.name), ['armed','begin','right','right_end','left','left_end','done']);
  const [armed, begin, right, r, left, l, done] = events;
  assert(armed.frame >= 2 && done.frame <= values.length + 1 && armed.ms === 0);
  for (const [i, e] of events.entries()) {
    if (i) assert(e.frame > events[i-1].frame && e.ms > events[i-1].ms);
    assert(Math.abs(Date.parse(e.utc) - Date.parse(armed.utc) - e.ms) < 150, 'camera clock drift');
    const elapsed = sum(values.slice(armed.frame - 1, e.frame - 1));
    assert(Math.abs(elapsed / 1000 - e.ms) < 180, 'camera and Present clocks disagree');
  }
  for (const [e, time] of [[begin,2000],[right,22000],[left,37000],[done,64000]])
    assert(e.ms >= time && e.ms <= time + 500);
  for (const [a,b] of [[right,r],[left,l]]) assert(b.frame - a.frame === 10 && b.ms - a.ms < 1250);
  const first = begin.frame + 1, last = minuteEnd(values, first);
  assert(l.frame < last && last < done.frame);
  return {first, last};
}

function owners(previous, current) {
  assert(current && previous && Date.parse(current.utc) > Date.parse(previous.utc), 'missing owner sample');
  const delta = numbers(current.v.map((x, i) => x - previous.v[i]));
  const [reads, changed, foreign, conflict, wrong, rejected] = delta;
  assert(changed + foreign + conflict + wrong <= reads && foreign + conflict + wrong === rejected,
    'inconsistent owner delta');
  return {reads, changed, foreign, conflict, wrong, ownerRejected: rejected};
}

export function auditRt(log, frametimes) {
  assert(log.endsWith('\n') && frametimes.endsWith('\n'), 'truncated file');
  assert(!/interrupted=true|camera minute veto|GPU page fault|device removed:|0x887a0020|host ray tracing: a program translated with ray queries is dispatched before/i.test(log));
  const {intervals, flags} = parseWater(log);
  assert(flags.hostRtOn && !flags.hostRtOff && !flags.deviceFaultMarker && !flags.panicMarker);
  const values = frametimes.split(/\r?\n/).slice(0, -1).map(s => {
    assert(/^[1-9]\d*$/.test(s) && +s <= 0xffffffff, 'invalid Present interval');
    return +s;
  });
  const warnings = [], shadows = [], events = [], rows = [], warned = new Set();
  let prev, current, shadowRows = 0, end = 2;
  for (const line of log.split(/\r?\n/)) {
    if (line.includes('Jjamppong camera minute')) {
      const [utc,name,f,ms] = marker(line, /^(\S+Z)\s+INFO\s+larp_hle::modules::gameinput::bench: Jjamppong camera minute v1 event="([a-z_]+)" frame=(\d+) elapsed_ms=(\d+)$/);
      const [frame,elapsed] = numbers([f,ms]);
      events.push({utc,name,frame,ms:elapsed});
    } else if (line.includes('host ray tracing: a dispatch over structures')) {
      const [utc,hash] = marker(line, /^(\S+Z)\s+WARN\s+larp_gpu::rt: host ray tracing: a dispatch over structures nothing has built is dropped \(LARP_DROP_UNBUILT_RT=0 runs it\) hash="([a-f0-9]{16})" title=0x[0-9a-f]+ why="a top level in the title's structure memory not built yet"$/);
      assert(!warned.has(hash), 'duplicate first-use warning');
      warned.add(hash);
      warnings.push({utc,hash});
    } else if (line.includes('Jjamppong shadow commands')) {
      const [utc,hash,family,...fields] = marker(line, /^(\S+Z)\s+INFO\s+larp_gpu::shadow_report: Jjamppong shadow commands shader=([0-9a-f]{16}) family=([a-z0-9_]+) host=(\d+) empty=(\d+) skipped=(\d+) direct=(\d+) indirect=(\d+) fallback=(\d+) lean=(\d+) unbuilt=(\d+)$/);
      const skipped = numbers(fields)[2];
      shadowRows++;
      if (skipped) shadows.push({utc,hash,family,skipped});
    } else if (line.includes('Jjamppong RT owner') && !line.includes('Jjamppong RT owner event v1 ')) {
      const [utc,...fields] = marker(line, /^(\S+Z)\s+INFO\s+larp_gpu::rt: Jjamppong RT owner v1 mode=Guard reads=(\d+) changed=(\d+) foreign=(\d+) conflict=(\d+) wrong=(\d+) rejected=(\d+)$/);
      const v = numbers(fields);
      assert(!current, 'unpaired owner sample');
      if (!prev) {
        assert(v.every(x => x === 0), 'missing initial owner snapshot');
        prev = {utc,v};
      } else current = {utc,v};
    } else if (line.includes('Jjamppong water interval')) {
      const row = intervals[rows.length];
      assert(row && row.rt && row.timed && current && line.startsWith(row.utc + ' '), 'unpaired report');
      const lag = Date.parse(row.utc) - Date.parse(current.utc);
      const duration = Date.parse(current.utc) - Date.parse(prev.utc);
      assert(Math.abs(duration - row.elapsed_us / 1000) < 500, 'report clock drift');
      assert(lag >= 0 && lag < 500, 'owner clock drift');
      const {through,frames,rt} = row;
      assert(through - frames === end && through <= values.length + 1, 'report coverage gap');
      const sample = values.slice(end - 1, through - 1);
      const drift = row.elapsed_us - sum(sample);
      assert(drift >= 0 && drift < frames && sample.reduce((a,b) => Math.max(a,b)) === row.max_us
        && sample.filter(t => t > 100000).length === row.over100, 'report disagrees with Present intervals');
      rows.push({from:end + 1, through, tops:rt.tops, refused:rt.refused,
        siteDrops:rt.site_drops, ...owners(prev,current)});
      end = through;
      prev = current;
      current = undefined;
    }
  }
  const {first,last} = camera(events,values);
  assert(rows.length === intervals.length && !current && end >= last && shadowRows > 0, 'incomplete RT coverage');
  for (const row of rows) {
    row.phase = row.through < first ? 'before' : row.from > last ? 'after' : 'overlap';
    if (row.phase === 'overlap') assert(row.reads && row.tops, 'missing RT activity');
  }
  for (const e of events) {
    // A trailing camera release can follow the final *complete* reporting period.
    const period = intervals.find(r => r.through >= e.frame);
    if (!period) continue;
    const dt = sum(values.slice(e.frame - 1, period.through - 1));
    assert(Math.abs(Date.parse(period.utc) - Date.parse(e.utc) - dt / 1000) < 180,
      'report and camera clocks disagree');
  }
  const totals = {};
  for (const phase of ['before','overlap','after']) {
    const group = rows.filter(r => r.phase === phase);
    const metric = k => {
      if (!group.length) return null;
      const total = sum(group.map(r => r[k]));
      assert(Number.isSafeInteger(total), 'unsafe sum');
      return total;
    };
    totals[phase] = {reports:group.length,siteDrops:metric('siteDrops'),
      ownerRejected:metric('ownerRejected'),refused:metric('refused')};
  }
  return {first,last,rows,totals,warnings,shadows,shadowRows,unreportedTail:values.length + 1 - end,
    performanceVerdict:null};
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  assert.equal(args.length, 2, 'expected play.log.err and frametimes.us from a closed run');
  console.log(JSON.stringify(auditRt(...args.map(p => readFileSync(p, 'utf8'))), null, 2));
}
