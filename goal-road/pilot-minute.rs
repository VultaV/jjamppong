// Local QA only. No new Action variant or free-form timing/axis parameters.
// A completed PLAYER + wake + yaw pair + pitch pair gates a single minute.
#[derive(Default)]
struct JjamMinute {
    released: u32,
    last_release: u64,
    run: Option<MinuteRun>,
}

impl JjamMinute {
    fn expected(&self, seq: u32, action: Action) -> bool {
        use Action::*;
        let prefix = [Player, Wake, PanRight, PanLeft, TiltUp, TiltDown];
        seq == self.released + 1 && prefix.get(self.released as usize) == Some(&action)
    }

    fn release(&mut self, seq: u32, action: Action, frame: u64, interrupted: bool) {
        if !interrupted && self.expected(seq, action) && frame > self.last_release {
            self.released = seq;
            self.last_release = frame;
        }
    }

    fn parse(&self, text: &str, frame: u64, last_png: u64) -> Option<u64> {
        let id = text.strip_suffix(" camera-minute\n")?.parse::<u64>().ok()?;
        (self.released == 6 && self.run.is_none() && text == format!("{id} camera-minute\n")
            && id > self.last_release.max(last_png) && frame.checked_sub(id)? <= 30)
            .then_some(id)
    }

    fn request(&self, dir: &Path, frame: u64, last_png: u64, why: &Refusal) -> Option<u64> {
        let file = dir.join("bench/step-007.txt");
        if why.fails("minute_path", !isolated(dir))
            || why.fails("minute_extra", dir.join("bench/step-008.txt").try_exists().unwrap_or(true))
            || why.fails("command_file", !regular(&file, 1, 64)) {
            return None;
        }
        let text = why.need("command_read", std::fs::read_to_string(file).ok())?;
        let id = why.need("minute_command", self.parse(&text, frame, last_png))?;
        let png = dir.join(format!("frame-{id}.png"));
        if why.fails("png_file", !regular(&png, 57, 48 * 1024 * 1024)) {
            return None;
        }
        let meta = why.need("png_metadata", png.metadata().ok())?;
        let time = why.need("png_mtime", meta.modified().ok())?;
        let age = why.need("png_clock", time.elapsed().ok())?;
        if why.fails("png_stale", age > Duration::from_millis(1200))
            || why.fails("png_receipt", !larp_gpu::capture::jjam_minute_png(id, meta.len())) {
            return None;
        }
        Some(id)
    }

    fn arm(&mut self, now: Instant, id: u64, frame: u64) {
        self.run = Some(MinuteRun::new(now, frame));
        larp_gpu::capture::jjam_minute_capture(true);
        tracing::info!(seq = 7u32, id, frame, action = %"CameraMinute", "Jjamppong QA started");
        minute_event("armed", frame, 0);
    }

    fn poll(&mut self, now: Instant, frame: u64, real: PadState, valid: bool, reason: &'static str) -> PadState {
        let Some(run) = self.run.as_mut() else { return real };
        let ms = now.saturating_duration_since(run.start).as_millis() as u64;
        let interrupted = match run.tick(ms, frame, real, valid, reason) {
            Ok((event, pad)) => {
                if let Some(name) = event { minute_event(name, frame, ms); }
                if event != Some("done") { return pad; }
                false
            }
            Err(reason) => {
                minute_event("aborted", frame, ms);
                tracing::info!(frame, reason, "Jjamppong camera minute veto v1");
                true
            }
        };
        self.run = None;
        larp_gpu::capture::jjam_minute_capture(false);
        tracing::info!(seq = 7u32, frame, interrupted, "Jjamppong QA released");
        real
    }
}

impl Drop for JjamMinute {
    fn drop(&mut self) {
        if self.run.is_some() { larp_gpu::capture::jjam_minute_capture(false); }
    }
}

fn minute_event(event: &'static str, frame: u64, elapsed_ms: u64) {
    tracing::info!(event, frame, elapsed_ms, "Jjamppong camera minute v1");
}

#[derive(Clone, Copy)]
enum MinutePhase {
    Warmup,
    AwaitRight,
    Right(u64, u64),
    AwaitLeft,
    Left(u64, u64),
    Cooldown,
    Closed,
}

struct MinuteRun {
    start: Instant,
    phase: MinutePhase,
    last_frame: u64,
    changed_ms: u64,
    last_ms: u64,
}

type MinuteSample = Result<(Option<&'static str>, PadState), &'static str>;

impl MinuteRun {
    fn new(start: Instant, frame: u64) -> Self {
        Self { start, phase: MinutePhase::Warmup, last_frame: frame, changed_ms: 0, last_ms: 0 }
    }

    // Monotonic wall clock for a common timing window at both frame rates.
    // Stick impulses are bounded in *both* frames and time, as in Rig::poll.
    // No late catch-up events, and no resuming an aborted interval.
    fn tick(&mut self, ms: u64, frame: u64, real: PadState, valid: bool, reason: &'static str) -> MinuteSample {
        use MinutePhase::*;
        let phase = std::mem::replace(&mut self.phase, Closed);
        if !valid { return Err(reason); }
        if real != PadState::default() { return Err("pad"); }
        if frame < self.last_frame || ms < self.last_ms { return Err("rollback"); }
        if ms - self.last_ms >= 1250 || ms - self.changed_ms >= 1250 { return Err("stall"); }
        if frame != self.last_frame { self.changed_ms = ms; }
        self.last_frame = frame;
        self.last_ms = ms;
        let (next, event, pad) = match phase {
            Closed => return Err("closed"),
            Warmup if ms > 2500 => return Err("late_begin"),
            Warmup if ms >= 2000 => (AwaitRight, Some("begin"), real),
            AwaitRight if ms > 22500 => return Err("late_right"),
            AwaitRight if ms >= 22000 =>
                (Right(frame, ms), Some("right"), Action::PanRight.sample()),
            AwaitLeft if ms > 37500 => return Err("late_left"),
            AwaitLeft if ms >= 37000 =>
                (Left(frame, ms), Some("left"), Action::PanLeft.sample()),
            Right(first, at) | Left(first, at) => {
                let right = matches!(phase, Right(..));
                let a = if right { Action::PanRight } else { Action::PanLeft };
                let frames = frame - first;
                if ms - at >= 1250 || frames > a.frames() { return Err("pulse_overrun"); }
                if frames < a.frames() {
                    (phase, None, a.sample())
                } else if right {
                    (AwaitLeft, Some("right_end"), real)
                } else {
                    (Cooldown, Some("left_end"), real)
                }
            }
            Cooldown if ms > 64500 => return Err("late_done"),
            Cooldown if ms >= 64000 => (Closed, Some("done"), real),
            _ => (phase, None, real),
        };
        self.phase = next;
        Ok((event, pad))
    }
}

#[cfg(test)]
mod jjam_minute_tests {
    use super::*;

    #[test]
    fn jjam_minute_prefix_and_freshness() {
        use Action::*;
        let mut m = JjamMinute::default();
        for (i, action) in [Player, Wake, PanRight, PanLeft, TiltUp, TiltDown].into_iter().enumerate() {
            let seq = i as u32 + 1;
            assert_eq!(m.parse("61 camera-minute\n", 64, 57), None);
            assert!(!m.expected(seq, Walk));
            assert!(!m.expected(seq + 1, action));
            m.release(seq, action, seq as u64 * 10, true);
            assert!(m.expected(seq, action));
            m.release(seq, action, seq as u64 * 10, false);
            assert!(!m.expected(seq, action));
        }
        assert_eq!(m.parse("61 camera-minute\n", 91, 57), Some(61));
        assert_eq!(m.parse("61 camera-minute\n", 92, 57), None);
        assert_eq!(m.parse("61 camera-minute\n", 64, 61), None);
        for bad in ["60 camera-minute\n", "65 camera-minute\n", "061 camera-minute\n",
                    "61 camera-minute", "61 pan-right\n", "61 camera-minute 2\n"] {
            assert_eq!(m.parse(bad, 64, 57), None);
        }
        assert!(Action::parse("camera-minute").is_none());
    }

    #[test]
    fn jjam_minute_bounded_camera_only() {
        for fps in [22u64, 30, 60, 120] {
            let mut r = MinuteRun::new(Instant::now(), 0);
            let mut events = Vec::new();
            let mut counts = [0, 0];
            let idle = PadState::default();
            for f in 0..=64*fps {
                let (e, p) = r.tick(f*1000/fps, f, idle, true, "ok").unwrap();
                if let Some(s) = e { events.push(s); }
                if p == Action::PanRight.sample() { counts[0] += 1; }
                else if p == Action::PanLeft.sample() { counts[1] += 1; }
                else { assert_eq!(p, idle); }
                assert_eq!(PadState { right_x: 0.0, ..p }, idle);
            }
            assert_eq!(events, ["begin","right","right_end","left","left_end","done"]);
            assert_eq!(counts, [10,10]);
            assert!(r.tick(64001, 64*fps, idle, true, "ok").is_err());
        }
    }

    #[test]
    fn jjam_minute_abort_is_terminal() {
        let idle = PadState::default();
        for (ms, frame, pad, valid, reason) in [
            (22001, 22, PadState { left_x: 0.001, ..idle }, true, "pad"),
            (22001, 22, idle, false, "focus_or_input"),
            (22001, 22, idle, false, "stop"),
            (22010, 21, idle, true, "rollback"),
            (22010, 33, idle, true, "pulse_overrun"),
            (23250, 22, idle, true, "stall"),
        ] {
            let mut r = MinuteRun::new(Instant::now(), 0);
            for i in 0..=22 {
                r.tick(i*1000, i, idle, true, "ok").unwrap();
            }
            assert_eq!(r.tick(ms, frame, pad, valid, reason), Err(reason));
            assert!(r.tick(23251, 34, idle, true, "ok").is_err());
        }
    }
}
