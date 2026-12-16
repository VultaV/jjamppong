import assert from 'node:assert/strict';

function source(input){
  let s=input.replaceAll('\r\n','\n');
  return {
    replace(before,after){
      const parts=s.split(before);
      assert.equal(parts.length,2,before);
      s=parts.join(after);
    },
    take(from,to){
      const i=s.indexOf(from),j=s.indexOf(to,i);
      assert(i>=0&&j>i);
      return s.slice(i,j);
    },
    finish(){return input.includes('\r\n')?s.replaceAll('\n','\r\n'):s;}
  };
}
export function readers(rt,body){
  const t=source(rt);
  const snap='    let mut held: smallvec::SmallVec<[Arc<Generation>; 4]> = smallvec::smallvec![s.latest().unwrap().clone()];';
  t.replace(snap,`    owner_snapshot(s, title)
}

${body.trim().replaceAll('\r\n','\n')}

fn owner_snapshot(s: &Versions, title: u64) -> Owners {
${snap}`);
  const original=t.take('        let held = readers(title);','    }\n    // A top level in the title');
  t.replace(original,`        let mode = anchor_mode();
        if mode != AnchorMode::Off {
            if let Some(result) = checked_binding(title, list.id(), pool, mode) {
                anchor_record(&result, mode, list.id(), hash);
                // Retain every generation even if the guarded read is refused.
                for g in result.held { keep_generation(list, g); }
                if let Some(binding) = result.binding {
                    count(hash, P_BOUND_HOST);
                    return Some(binding);
                }
                if mode == AnchorMode::Guard && result.issue.is_some() {
                    count(hash, P_DROPPED);
                    return None;
                }
            }
        } else {
${original.trimEnd().split('\n').map(l=>'    '+l).join('\n')}
        }
`);
  const hook='pub(crate) fn water_counts() -> [u64; 7] {';
  t.replace(hook,hook+'\n    anchor_report();');
  return t.finish();
}
export function completion(host){
  const h=source(host);
  const publish='        FINISHED.store(this_submission, Ordering::Release);';
  const block=h.take('        // SAFETY: a plain query.\n        if unsafe { self.device.GetDeviceRemovedReason() }.is_err() {\n            // Flights sent ahead were settled','        submitting(3, runs.len());');
  h.replace(block,'');
  h.replace(publish,block+publish);
  const event='                    self.fences[crate::queues::GRAPHICS].SetEventOnCompletion(value, self.event)\n                });\n                match waited {\n                    Ok(()) => {';
  h.replace(event,event.replace('self.event)','self.event).map(|_| value)').replace('Ok(())','Ok(expected)'));
  const awake='                        stood(started);\n                        working(true);\n                    }\n                    // Not sent, or sent and not waited for:';
  h.replace(awake,`                        // All wait backends converge here. A signalled event alone
                        // cannot prove the fence reached this submission.
                        let observed = self.fences[crate::queues::GRAPHICS].GetCompletedValue();
                        if !jjam_sync_reached(expected, observed) {
                            fail(format_args!("invalid synchronous completion expected={expected} observed={observed}{}{}",
                                self.removal_data(&runs), last_notes(&runs)));
                        }
${awake}`);
  return h.finish()+`
fn jjam_sync_reached(expected: u64, observed: u64) -> bool {
    observed != u64::MAX && observed >= expected
}

#[test]
fn jjam_sync_removal_and_short_fence_are_not_completion() {
    assert!(!jjam_sync_reached(8, 7));
    assert!(jjam_sync_reached(8, 8));
    assert!(jjam_sync_reached(8, 9));
    assert!(!jjam_sync_reached(8, u64::MAX));
    assert!(!jjam_sync_reached(u64::MAX, u64::MAX));
}
`;
}
