import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {restore} from './materialize.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const trials = fs.readdirSync(path.join(root, 'trials')).filter(n => /^\d{2}$/.test(n)).sort();
assert(trials.length > 0);
let measured = 0;
for (const [i, n] of trials.entries()) {
  assert.equal(n, String(i + 1).padStart(2, '0'));
  const base = 'trials/' + n + '/';
  const r = JSON.parse(read(base + 'result.json'));
  assert.equal(r.trial, i + 1);
  assert.match(r.sourceSha256, /^[0-9a-f]{64}$/);
  assert(read('README.md').includes('(' + base + ')'));
  assert(read(base + 'README.md').includes(r.sourceSha256));
  if (r.status === 'measured') {
    const m = r.measurement;
    const c = JSON.parse(read(base + 'config.json'));
    assert.equal(c.fg, false);
    assert.equal(c.rt, 'hardware');
    assert.deepEqual(c.output, [3840, 2160]);
    assert(Math.abs(m.frames / m.seconds - m.fps) < 0.01);
    assert(m.low1Fps > 0 && m.low1Fps <= m.fps);
    assert.equal(m.targetFps, c.cap);
    measured++;
  } else assert.equal(r.measurement, null);
  if (n === trials.at(-1)) assert.equal(JSON.parse(read('upstream.json')).sourceSha256, r.sourceSha256);
}
console.log({trials: trials.length, measured});
if (process.argv[2]) console.log(restore(process.argv[2], '--verify'));
