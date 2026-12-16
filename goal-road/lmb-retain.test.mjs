import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {retainUploads} from './lmb-retain.mjs';

const read = name => readFileSync(new URL(name, import.meta.url),'utf8').replaceAll('\r\n','\n');
const src = read('../bench-lmb-anchor/crates/larp-gpu/src/host.rs');
const fragment = read('./lmb-retain.rs');
const hook = '            jjam_retain::report();\n';
const begin = '        if jjam_retain::enabled() {\n';
const original = '        for u in uploads {\n            retire(u.buffer);\n            retire(u.host);\n        }';

test('Anchor preserves copies, submission, lifetime fences and original disabled path', () => {
  const out = retainUploads(src);
  assert(out.endsWith('\n'+fragment));
  const host = out.slice(0,-fragment.length-1);
  const start = host.indexOf(begin);
  const stop = host.indexOf(original, start);
  assert(start > host.indexOf('fn object_send(') && stop > start);
  const opt = host.slice(start,stop);
  assert.match(opt, /uploads\.into_iter\(\)\.map\(\|u\| \(u\.buffer, u\.host\)\),\n +\|a, b\| a\.as_raw\(\) == b\.as_raw\(\),\n +retire,\n +retire,/);
  assert.match(opt, /jjam_retain::record\(counts\);\n +return;\n +}\n$/);
  assert.equal(host.replace(opt,'').replace(hook,''),src);
  assert.equal(retainUploads(src.replaceAll('\n','\r\n')),out.replaceAll('\n','\r\n'));
});

test('only JJAM_LMB_RETAIN=1 enables counters and periodic cumulative reporting', () => {
  const out = retainUploads(src);
  assert(fragment.includes('std::env::var("JJAM_LMB_RETAIN").as_deref() == Ok("1")'));
  assert(fragment.includes('if !enabled() {\n            return;'));
  assert.equal(fragment.split('tracing::').length,2);
  assert.equal(out.split(hook).length,2);
  assert(out.includes(hook+'            crate::water_report::report();'));
  assert(!fragment.includes('GetDesc('));
  assert(fragment.includes('Jjamppong LMB retain v1 drains={} multi={} matched={} uploads={} hosts={} retired={} skipped={}'));
});

test('reject duplicate staging, changed retirement ordering and missing meter hook', () => {
  assert.throws(() => retainUploads(retainUploads(src)));
  assert.throws(() => retainUploads(src.replace(original,original.replace('retire(u.host);','drop(u.host);'))));
  assert.throws(() => retainUploads(src.replace('crate::water_report::report();','')));
  assert.throws(() => retainUploads(src+src));
});
