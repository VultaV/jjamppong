import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {presentKind} from './lmb-present-kind.mjs';

const src = readFileSync(new URL('../bench-lmb-flight/crates/larp-gpu/src/host.rs', import.meta.url), 'utf8');
const patched = presentKind(src);

test('only execute_own passes the third submit argument as true', () => {
  assert.match(src, /fn submit<'a>\(\s*&'a self,\s*runs: &\[&HostList\],\s*late: bool,\s*own: bool,/);
  assert.deepEqual([...src.matchAll(/self\.submit\(([^,]+), (true|false), (true|false),/g)].map(m => m.slice(1)), [
    ['runs', 'false', 'false'], ['&runs', 'true', 'false'], ['&[list]', 'true', 'true']
  ]);
  assert.match(src, /fn execute_own\([^{}]+\{\s*late_threads\(\);\s*let Some\(\(submitted, sent\)\) = self\.submit\(&\[list\], true, true,/);
  assert.equal(src.match(/self\.execute_own\(/g).length, 1);
  assert.match(src, /copy\.close\(\);\s*let flown = match slot \{\s*Some\(i\) => \{\s*let flown = self\.execute_own\(copy\);/);
});

test('kind 7 affects only send_groups tail, preserving all other source bytes', () => {
  const groups = patched.slice(patched.indexOf('    fn send_groups('), patched.indexOf('        Ok((marks, last))'));
  assert.match(groups, /ends: &\[usize\],\s*own: bool,/);
  assert.match(groups, /let last = self\.send_lists\(submitted, queue, &lists\[start\.\.\], flight40::Info \{ kind: if own \{ 7 \} else \{ flight40::TAIL \},/);
  assert.match(patched, /self\.send_groups\(&mut submitted, queue, &lists, runs\.len\(\), &ends, own\)/);
  assert.equal(patched.replace(/(ends: &\[usize\],)\r?\n        own: bool,/, '$1')
    .replace('&ends, own)', '&ends)')
    .replace('if own { 7 } else { flight40::TAIL }', 'flight40::TAIL'), src);
});

test('rejects wrong host revisions and repeated application', () => {
  assert.throws(() => presentKind(src + ' '), /bench-lmb-flight/);
  assert.throws(() => presentKind(patched), /bench-lmb-flight/);
});
