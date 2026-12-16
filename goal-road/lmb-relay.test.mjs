import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {relayEvidence,observeExpiry} from './lmb-relay.mjs';

const read = path => readFileSync(new URL('../bench-lmb-anchor/crates/larp-gpu/src/'+path,import.meta.url),'utf8').replaceAll('\r\n','\n');
const anchor = read('host.rs');
const callback = 'jjam_relay_wait_card(event, "the relay", || jjam_relay_slow(host, queue, target));';
const wrapper = [
  '    jjam_relay_wait_card(event, what, || {});','}','','fn jjam_relay_wait_card(event: HANDLE, what: &\'static str, on_slow: impl Fn()) {','',
].join('\n');

test('relay evidence preserves the original event and entire wait body', () => {
  const out = relayEvidence(anchor);
  const restored = out.split('\n// Sequential observations for triage only.')[0]
    .replace(callback,'wait_card(event, "the relay");')
    .replace(wrapper,'')
    .replace('cardwait::observed_wait','cardwait::wait').replace('}, &on_slow);','});')
    .replace('\n            on_slow();\n','\n');
  assert.equal(restored,anchor);
  assert.equal(relayEvidence(anchor.replaceAll('\n','\r\n')),out.replaceAll('\n','\r\n'));
  assert(out.includes('cardwait::observed_wait(event, what, || {\n            on_slow();\n            #[cfg(feature = "diagnostics")]'));
  const watchdog = read('host/cardwait.rs');
  const observed=observeExpiry(watchdog);
  assert.throws(()=>observeExpiry(observed));
  assert(observed.includes('elapsed >= bound) {\n            on_timeout();'));
  assert.equal(observed.slice(observed.indexOf('    let mode = mode();')).replace('            on_timeout();\n',''),
    watchdog.slice(watchdog.indexOf('    let mode = mode();')));
  assert.match(watchdog,/elapsed >= Duration::from_secs\(5\)\s+&& let Some\(on_slow\) = on_slow\.take\(\)\s+\{\s+on_slow\(\);/);
});

test('only the slow observation can read extra fences, without locking or signalling', () => {
  const out = relayEvidence(anchor);
  assert.equal(out.split(callback).length,2);
  const before = out.split('fn jjam_relay_slow(')[0];
  assert.equal(before.split('.GetCompletedValue()').length,anchor.split('.GetCompletedValue()').length);
  const slow = out.slice(before.length).split('#[cfg(test)]')[0];
  assert.equal(slow.split('.GetCompletedValue()').length,5);
  assert.equal(slow.split('.load(Ordering::Acquire)').length,5);
  assert.doesNotMatch(slow,/\.lock\(|\.try_lock\(|\.store\(|\.Signal\(|\.Wait\(|SetEventOnCompletion|wait_card\(/);
  assert(before.includes('observed == u64::MAX || target == u64::MAX'));
  assert(before.includes('invalid_mask={} started={} finished={}'));
});

test('reject retain instrumentation, changed watchdog hooks and repeated staging', () => {
  assert.throws(() => relayEvidence(relayEvidence(anchor)));
  assert.throws(() => relayEvidence(anchor+'\nmod jjam_retain {}'));
  assert.throws(() => relayEvidence(anchor.replace('wait_card(event, "the relay");','')));
  assert.throws(() => relayEvidence(anchor.replace('cardwait::wait(event, what, || {','')));
  assert.throws(() => relayEvidence(anchor+anchor));
});
