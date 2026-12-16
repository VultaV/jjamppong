// Restore a verified source snapshot from a local VODKA Git object store.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const sha256 = data => createHash('sha256').update(data).digest('hex');
const pinned = 'eeb86aeed707beb080e1be68b2aec411ac8d9cbd';
const load = file => fs.readFileSync(path.join(root, file));

export function restore(upstream, dest, manifest = JSON.parse(load('upstream.json')), read = load) {
  assert.equal(manifest.commit, pinned);
  const original = manifest.originalFiles;
  const files = [...original, ...manifest.overlayFiles].sort();
  assert.equal(new Set(files.map(f => f.toLowerCase())).size, files.length);
  for (const f of files) {
    assert.match(f, /^[A-Za-z0-9_.\/-]+$/);
    for (const part of f.split('/')) {
      assert(part && !part.endsWith('.') && !/^(\.git$|(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$))/i.test(part), f);
    }
  }
  const batch = execFileSync('git', ['--no-replace-objects', '-C', path.resolve(upstream), 'cat-file', '--batch'], {
    input: original.map(f => pinned + ':' + f + '\n').join(''), maxBuffer: 256 * 1024 * 1024,
    env: {...process.env, GIT_NO_LAZY_FETCH: '1'}, windowsHide: true
  });
  const data = new Map();
  let pos = 0;
  for (const f of original) {
    const end = batch.indexOf(10, pos);
    assert(end > pos, f);
    const header = batch.toString('utf8', pos, end);
    const match = /^([0-9a-f]{40}) blob (\d+)$/.exec(header);
    assert(match, 'Missing upstream object for ' + f);
    pos = end + 1 + Number(match[2]);
    assert.equal(batch[pos++], 10, f);
    data.set(f, batch.subarray(end + 1, pos - 1));
  }
  assert.equal(pos, batch.length);
  for (const f of manifest.overlayFiles) data.set(f, read('engine/' + f));
  const digest = sha256(JSON.stringify(files.map(f => [f, sha256(data.get(f))])));
  assert.equal(digest, manifest.sourceSha256, 'Source mismatch. No files written.');
  if (dest !== '--verify') {
    const out = path.resolve(dest);
    fs.mkdirSync(out); // Require a new directory. Do not change an existing checkout.
    for (const [f, buf] of data) {
      const name = path.join(out, f);
      fs.mkdirSync(path.dirname(name), {recursive: true});
      fs.writeFileSync(name, buf, {flag: 'wx'});
    }
  }
  return {files: files.length, sha256: digest};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , up, dest] = process.argv;
  assert(up && dest && process.argv.length === 4,
    'node tools/materialize.mjs <local-upstream-git> <--verify|new-output-directory>');
  console.log(restore(up, dest));
}
