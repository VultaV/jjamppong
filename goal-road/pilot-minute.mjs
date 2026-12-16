// Patch only the two files from the reviewed guard-quality source. The CLI
// parser and the desktop input stack never gain a new general-purpose action.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

function requireSource(source, hash) {
  assert.equal(typeof source, 'string');
  assert.equal(createHash('sha256').update(source).digest('hex'), hash);
}
function once(source, anchor, replacement) {
  const parts = source.split(anchor);
  assert.equal(parts.length, 2, anchor);
  return parts.join(replacement);
}

export function minute(bench, capture) {
  requireSource(bench, 'da4dceada1a815fd801539e832fea36a819e4c7f382cb899b24d22f089b65c82');
  requireSource(capture, '35571cb6a15cbd3f556ccb13d479f49fbd65d5c448a22d2afe90c3b032d21e68');
  const code = readFileSync(new URL('./pilot-minute.rs', import.meta.url), 'utf8');
  const edit = (a, b) => { bench = once(bench, a, b); };
  edit('pub(super) struct Rig {', 'pub(super) struct Rig {\n    minute: Option<JjamMinute>,');
  edit('        let local_test = isolated(&dir);', `        let local_test = isolated(&dir);
        let parked_fixture = local_test && std::env::var("JJAM_QA_PARKED").as_deref() == Ok("v457");
        let minute = match std::env::var_os("JJAM_QA_MINUTE") {
            None => None,
            Some(value) if value == "1" && parked_fixture => Some(JjamMinute::default()),
            _ => return None,
        };`);
  edit('            parked_fixture: local_test && std::env::var("JJAM_QA_PARKED").as_deref() == Ok("v457"),',
       '            parked_fixture,\n            minute,');
  edit('            || blocked_by.fails("pad", real.pressed())',
       '            || blocked_by.fails("pad", real.pressed() || (self.minute.is_some() && real != PadState::default()))');
  edit('        if !due && self.active.is_none() {', `        let measuring = self.minute.as_ref().is_some_and(|m| m.run.is_some());
        if !due && self.active.is_none() && !measuring {`);
  edit('        if due {\n            self.last_poll = now;', `        if measuring {
            if due { self.last_poll = now; }
            let why = Refusal::default();
            let stop = self.dir.join("bench/stop").try_exists().unwrap_or(true);
            let conflict = due && self.dir.join("bench/step-008.txt").try_exists().unwrap_or(true);
            let valid = !stop && !conflict && !busy && allowed(Action::PanRight, false, &why)
                && INPUT.load(Relaxed) == input && super::host::focused();
            let reason = if stop { "stop" } else if conflict { "command_conflict" } else if busy { "input" }
                else { why.0.get().unwrap_or("focus_or_input") };
            let state = self.minute.as_mut().unwrap()
                .poll(Instant::now(), frame, real, valid, reason);
            if stop {
                self.stopped = true;
                tracing::info!(frame, "Jjamppong QA stopped");
            }
            return state;
        }
        if due {
            self.last_poll = now;`);
  edit('            let request = self.read(frame, &refusal);', `            // In this one-shot protocol a later command never overlaps
            // an active prefix step or takes ownership of its release.
            if self.minute.is_some() && seq >= 7 && self.active.is_none() {
                if seq == 7 && self.dir.join("bench/step-007.txt").try_exists().unwrap_or(true) {
                    self.seq += 1; // consume even a malformed or interrupted admission
                    let m = self.minute.as_mut().unwrap();
                    let request = m.request(&self.dir, frame, self.last_frame, &refusal);
                    if let Some(id) = request
                        && !blocked
                        && refusal.passes("idle_short", now.duration_since(self.idle) >= Duration::from_secs(2))
                        && allowed(Action::PanRight, self.player_used, &refusal)
                        && refusal.passes("manual_input", INPUT.load(Relaxed) == input)
                        && refusal.passes("unfocused", super::host::focused())
                        && refusal.passes("stop", !self.dir.join("bench/stop").try_exists().unwrap_or(true))
                    {
                        self.last_frame = id;
                        m.arm(Instant::now(), id, frame);
                    } else {
                        let reason = refusal.0.get().or(blocked_by.0.get()).unwrap_or("minute");
                        tracing::info!(seq, frame, reason, "Jjamppong QA refused");
                    }
                }
                // Terminal after sequence 7. Still acknowledge a later stop.
                return real;
            }
            let request = if self.minute.is_some() && self.active.is_some() {
                None
            } else {
                self.read(frame, &refusal)
            };`);
  edit('                if let Some((id, action)) = request', `                if let Some((id, action)) = request
                    && refusal.passes("minute_order", self.minute.as_ref()
                        .is_none_or(|m| m.expected(seq, action)))`);
  edit('            self.idle = sampled;', `            if let Some(m) = &mut self.minute {
                m.release(seq, step.action, frame, interrupted);
            }
            self.idle = sampled;`);
  bench += '\n' + code.replaceAll('\r\n', '\n');

  // Only mute the automatic power-of-two branch. Preserve F7, "now",
  // LARP_CAPTURE_FRAMES and world-triggered captures, even while timing.
  capture = once(capture, '/// Whether frame `n` is saved.', `// A receipt for the newest completed full-resolution capture in this process.
// Bind the runner's fresh frame to a successful write, not just an existing path.
static JJAM_MINUTE_PNG: std::sync::Mutex<Option<(u64, u64, std::time::Instant)>> =
    std::sync::Mutex::new(None);
static JJAM_MINUTE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn jjam_minute_capture(active: bool) {
    JJAM_MINUTE.store(active, std::sync::atomic::Ordering::Release);
}
pub fn jjam_minute_png(frame: u64, len: u64) -> bool {
    JJAM_MINUTE_PNG.lock().is_ok_and(|entry| entry.as_ref().is_some_and(|&(id, bytes, when)|
        id == frame && len == bytes && when.elapsed() <= std::time::Duration::from_millis(1200)))
}

/// Whether frame \x60n\x60 is saved.`);
  capture = once(capture, 'n.is_power_of_two() || listed(n)',
    '(n.is_power_of_two() && !JJAM_MINUTE.load(std::sync::atomic::Ordering::Acquire)) || listed(n)');
  capture = once(capture, 'match std::fs::write(&path, png) {', 'match std::fs::write(&path, &png) {');
  capture = once(capture, '            Ok(()) => tracing::trace!(path = %path.display(), "capture: picture saved"),', `            Ok(()) => {
                if (w, h) == (3840, 2160)
                    && std::env::var("JJAM_QA_MINUTE").as_deref() == Ok("1")
                    && let Some(id) = path.file_stem().and_then(|s| s.to_str())
                        .and_then(|s| s.strip_prefix("frame-")).and_then(|s| s.parse::<u64>().ok())
                    && let Ok(mut entry) = JJAM_MINUTE_PNG.lock()
                    && entry.as_ref().is_none_or(|&(last, _, _)| last < id)
                {
                    *entry = Some((id, png.len() as u64, std::time::Instant::now()));
                }
                tracing::trace!(path = %path.display(), "capture: picture saved");
            }`);
  return {bench, capture};
}
