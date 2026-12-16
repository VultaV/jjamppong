// Flight 40 reserves kinds 1..6. Tag only the asynchronous present copy's
// final signal. A regular submission can also have one list and one run.
import assert from 'node:assert/strict';
import {sha} from './shadow-local.mjs';

export function presentKind(source) {
  assert.equal(sha(source), '030131c619e30f333204e47594bc4055b187743d1acae86581ebdc15b8c56f09',
    'expected the unmodified bench-lmb-flight host.rs');
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  function change(before, after) {
    assert.equal(source.split(before).length, 2, before);
    source = source.replace(before, () => after);
  }
  const params = '        runs: usize,' + eol + '        ends: &[usize],';
  change(params, params + eol + '        own: bool,');
  change('self.send_groups(&mut submitted, queue, &lists, runs.len(), &ends)',
    'self.send_groups(&mut submitted, queue, &lists, runs.len(), &ends, own)');
  change('kind: flight40::TAIL,', 'kind: if own { 7 } else { flight40::TAIL },');
  return source;
}
