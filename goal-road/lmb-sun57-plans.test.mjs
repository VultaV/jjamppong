import test from 'node:test';
import assert from 'node:assert/strict';
import {sunPlans} from './lmb-sun57-plans.mjs';
const at = '2026-12-16T00:00:00.123456Z';
const first = at + '  INFO larp_gpu::pipeline::host: Jjamppong sun plan v1 hash=2f03a2df10503cef lean=true promoted=0';
const second = first.replace('2f03a2df10503cef','9991e29feaa26e3e');

test('both built plans must have a lean layout and no promoted roots', () => {
  for (const lines of [[first,second],[second,first]]) {
    const result = sunPlans(lines.join('\r\n'));
    assert.equal(result.complete,true);
    assert.deepEqual(result.plans,{'2f03a2df10503cef':at,'9991e29feaa26e3e':at});
  }
});
test('missing or partial records are inconclusive', () => {
  for (const s of ['', first, second, 'dispatch 9991e29feaa26e3e']) assert.equal(sunPlans(s).complete,false);
});
test('invalid, duplicate, neighboring and promoted plans are rejected', () => {
  for (const s of [second.replace('true','false'),second.replace('promoted=0','promoted=1'),
    second.replace('v1','v2'),second.replace('e3e ','e3f '),second.replace(at,'xxZ'),
    second.slice(0,-1),second.replace('::host:',':'),first]) {
    assert.throws(() => sunPlans(first+'\n'+s));
  }
});
