// Allow a bounded set of future QA labels in this binary. Each run still
// needs separate registration by the controller and a fresh isolated root.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const pin='79ecab251d4e51c7f52ab5b9912ef2298f64b602b940b8ee8921446d9a95c49d';
export function transform(input) {
  assert.equal(createHash('sha256').update(input).digest('hex'),pin);
  const raw=input.toString();
  const keys=Array.from({length:12},(_,i)=>'"pad-'+(105+i)+'"').join(' | ');
  const changes=[
    ['"pad-103" | "pad-104"',keys],
    ['camera_test_arm_103()', 'camera_test_arm_105()'],
    ['matches!(i, 103 | 104)','(105..=116).contains(&i)'],
    ['"pad-101", "pad-102",','"pad-103", "pad-104", "pad-0105", "pad-+105", "pad-105/", "pad-116 ", "pad-101", "pad-102",']
  ];
  let t=raw;
  for(const [a,b] of changes){assert.equal(t.split(a).length,2);t=t.replace(a,b)}
  const out=Buffer.from(t);
  for(const [a,b] of changes.reverse())t=t.replace(b,a);
  assert.equal(t,raw);
  return out;
}
