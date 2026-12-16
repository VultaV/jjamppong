// Apply only to the pinned QA controller. No changes to live input or rendering.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const pin='205f5d1ffd6d2a30856a5c02b524e66311735210faff7ed7c47f64619441bc96';
const ready=`
        // Read-only readiness for the isolated minute. Focus and physical
        // input are still checked at admission and during every sample.
        if due && local_test && self.seq == 7 && self.active.is_none()
            && self.minute.is_some() && !measuring
        {
            let focused = super::host::focused() && !busy;
            let previous = self.minute_focus.is_some();
            if focused {
                self.minute_focus.get_or_insert(now);
            } else {
                self.minute_focus = None;
            }
            if previous != focused || self.minute_notice.is_none_or(|t| now.duration_since(t) >= Duration::from_millis(400)) {
                self.minute_notice = Some(now);
                let stable_ms = self.minute_focus.map_or(0, |t| now.duration_since(t).as_millis() as u64);
                tracing::info!(frame, focused, stable_ms, "Jjamppong minute focus v1");
            }
        }
`;
export function transform(input) {
  assert.equal(createHash('sha256').update(input).digest('hex'),pin);
  const raw=input.toString(),nl=raw.includes('\r\n')?'\r\n':'\n';
  let t=raw.replaceAll('\r\n','\n');
  const edits=[
    ['"pad-101" | "pad-102"','"pad-103" | "pad-104"'],
    ['camera_test_arm_101()', 'camera_test_arm_103()'],
    ['matches!(i, 101 | 102)','matches!(i, 103 | 104)'],
    ['"pad-0101",','"pad-101", "pad-102", "pad-0103", "pad-0101",'],
    ['    last_poll: Instant,','    minute_focus: Option<Instant>,\n    minute_notice: Option<Instant>,\n    last_poll: Instant,'],
    ['            last_poll: now,','            minute_focus: None,\n            minute_notice: None,\n            last_poll: now,'],
    ['        if measuring {\n            if due { self.last_poll = now; }',ready+'        if measuring {\n            if due { self.last_poll = now; }']
  ];
  for(const [a,b] of edits){assert.equal(t.split(a).length,2,a);t=t.replace(a,b)}
  const out=Buffer.from(t.replaceAll('\n',nl));
  for(const [a,b] of edits.reverse())t=t.replace(b,a);
  assert(t.replaceAll('\n',nl)===raw);
  return out;
}
