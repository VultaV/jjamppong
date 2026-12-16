import assert from 'node:assert/strict';

// Instrument only a slow wait and expiry of the existing watchdog. Preserve
// LINE ownership, the event, wait bound, or criteria for landing submissions.
export function relayEvidence(hostText) {
  let raw = hostText.replaceAll('\r\n','\n');
  assert(!/jjam_(?:relay|retain)/.test(raw), 'expected Anchor without retain or relay changes');
  function once(before,after) {
    const parts = raw.split(before);
    assert.equal(parts.length,2,'expected one Anchor site: '+before.slice(0,90));
    raw = parts.join(after);
  }
  const arm = '                    host.fences[queue].SetEventOnCompletion(target, event).map(|()| {\n';
  once(arm+'                        wait_card(event, "the relay");',
       arm+'                        jjam_relay_wait_card(event, "the relay", || jjam_relay_slow(host, queue, target));');
  const wait = "fn wait_card(event: HANDLE, what: &'static str) {";
  once(wait,wait+[
    '', '    jjam_relay_wait_card(event, what, || {});', '}', '',
    "fn jjam_relay_wait_card(event: HANDLE, what: &'static str, on_slow: impl Fn()) {",
  ].join('\n'));
  const callback = '        cardwait::wait(event, what, || {\n';
  const prior = '            #[cfg(feature = "diagnostics")]\n            unfinished_flights();';
  once(callback+prior+'\n        });',callback.replace('::wait','::observed_wait')+'            on_slow();\n'+prior+'\n        }, &on_slow);');
  raw += fragment;
  return hostText.includes('\r\n') ? raw.replaceAll('\n','\r\n') : raw;
}

export function observeExpiry(text){
  const source=text.replaceAll('\r\n','\n');
  const signature='pub(super) fn wait(event: HANDLE, what: &str, on_slow: impl FnOnce()) {';
  const at='        if bound.is_some_and(|bound| elapsed >= bound) {\n';
  assert(!source.includes('observed_wait')&&source.split(signature).length===2&&source.split(at).length===2);
  const out=source.replace(signature,signature+'\n    observed_wait(event, what, on_slow, || {});\n}\n\n'+
    'pub(super) fn observed_wait(event: HANDLE, what: &str, on_slow: impl FnOnce(), on_timeout: impl FnOnce()) {')
    .replace(at,at+'            on_timeout();\n');
  return text.includes('\r\n')?out.replaceAll('\n','\r\n'):out;
}

const fragment = `
// Sequential observations for triage only. Values may advance between reads.
// Never interpret the removal sentinel as evidence that work has completed.
fn jjam_relay_line(
    queue: usize, target: u64, done: [u64; 4], sent: [u64; 4], started: u64, finished: u64,
) -> String {
    let (label, observed) = match queue {
        crate::queues::GRAPHICS => ("graphics", done[0]),
        crate::queues::COMPUTE => ("compute", done[1]),
        _ => ("unknown", u64::MAX),
    };
    let state = if observed == u64::MAX || target == u64::MAX {
        "invalid"
    } else if observed < target {
        "behind"
    } else {
        "reached"
    };
    // Bits 0..3 correspond to graphics, compute, copy and tile completion.
    let invalid = done.iter().enumerate().fold(0u8, |mask, (i, &value)| {
        mask | (u8::from(value == u64::MAX) << i)
    });
    format!(
        concat!(
            "Jjamppong LMB relay v1 queue={} target={} state={} ",
            "gfx_done={} compute_done={} copy_done={} tiles_done={} ",
            "gfx_sent={} compute_sent={} copy_sent={} tiles_sent={} ",
            "invalid_mask={} started={} finished={}"
        ),
        label, target, state, done[0], done[1], done[2], done[3],
        sent[0], sent[1], sent[2], sent[3], invalid, started, finished
    )
}

fn jjam_relay_slow(host: &Host, queue: usize, target: u64) {
    // Called on slow wait and again on timeout, outside LINE and the submission
    // lock. Use published counters only. No wait, signal, or queue mutation.
    // SAFETY: the live Host owns all four fences for the entire callback.
    let done = unsafe {
        [
            host.fences[crate::queues::GRAPHICS].GetCompletedValue(),
            host.fences[crate::queues::COMPUTE].GetCompletedValue(),
            host.copy_fence.GetCompletedValue(),
            host.tiles_fence.GetCompletedValue(),
        ]
    };
    let sent = [
        host.signalled[crate::queues::GRAPHICS].load(Ordering::Acquire),
        host.signalled[crate::queues::COMPUTE].load(Ordering::Acquire),
        host.copy_sent.load(Ordering::Acquire),
        host.tiles_sent.load(Ordering::Acquire),
    ];
    tracing::warn!("{}", jjam_relay_line(queue, target, done, sent, started(), finished()));
}

#[cfg(test)]
mod jjam_relay_tests {
    use super::jjam_relay_line;
    use crate::queues::{COMPUTE, GRAPHICS};

    #[test]
    fn jjam_relay_graphics_and_compute_use_the_target_fence_only() {
        let done = [11, 5, 3, 2];
        let sent = [12, 5, 3, 2];
        assert_eq!(jjam_relay_line(GRAPHICS, 12, done, sent, 20, 19), concat!(
            "Jjamppong LMB relay v1 queue=graphics target=12 state=behind ",
            "gfx_done=11 compute_done=5 copy_done=3 tiles_done=2 ",
            "gfx_sent=12 compute_sent=5 copy_sent=3 tiles_sent=2 ",
            "invalid_mask=0 started=20 finished=19"
        ));
        for (target, state) in [(4, "reached"), (5, "reached"), (6, "behind")] {
            let line = jjam_relay_line(COMPUTE, target, done, sent, 20, 19);
            assert!(line.contains(&format!("queue=compute target={target} state={state} ")));
        }
    }

    #[test]
    fn jjam_relay_sentinels_preserve_queue_identity_and_full_width() {
        let m = u64::MAX;
        for bits in 0u8..16 {
            let done = std::array::from_fn(|i| if bits & (1u8 << i) != 0 { m } else { m - 1 });
            for queue in [GRAPHICS, COMPUTE] {
                let line = jjam_relay_line(queue, m - 1, done, [1; 4], 3505, 3500);
                let state = if bits & (1u8 << queue) != 0 { "invalid" } else { "reached" };
                assert!(line.contains(&format!("target=18446744073709551614 state={state} ")));
                assert!(line.ends_with(&format!("invalid_mask={bits} started=3505 finished=3500")));
            }
        }
        assert!(jjam_relay_line(COMPUTE, m, [0; 4], [1; 4], 1, 0).contains("state=invalid "));
        assert!(jjam_relay_line(77, 1, [1; 4], [1; 4], 1, 0).contains("queue=unknown target=1 state=invalid "));
    }
}
`;
