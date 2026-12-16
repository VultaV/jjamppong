// Ordinary RT expiry. The submission lock can visit sparse::send several
// times between two presents, so the allowance lives in the registry.
// Never budget mappings, dead resources, geometry or fence retirement.
const PACE_COUNT: u32 = 128;
const PACE_BYTES: u64 = 16 << 20;
const PACE_PROBES: u32 = 512;
const PACE_EXTRA_US: u64 = 1_000_000;
const PACE_IDLE_MAX: u64 = 256 << 20;

#[derive(Default, Clone, Copy)]
pub(super) struct Pace {
    frame: Option<u64>,
    count: u32,
    bytes: u64,
    probes: u32,
    pub limited_frames: u64,
    pub limited_calls: u64,
    pub scheduled: u64,
    pub peak: u32,
    pub bypasses: u64,
    reported: bool,
}

impl Pace {
    pub const EMPTY: Self = Self {
        frame: None, count: 0, bytes: 0, probes: 0, limited_frames: 0,
        limited_calls: 0, scheduled: 0, peak: 0, bypasses: 0, reported: false,
    };

    // A cached DXGI budget is advisory. A missed or stale sample means
    // ordinary retirement. Never issue a driver query under the registry lock.
    pub fn begin(&mut self, frame: u64, slack: Option<u64>, pressure: u32,
                 idle: u64, errors: u64) -> bool {
        if self.frame != Some(frame) {
            self.frame = Some(frame);
            self.count = 0;
            self.bytes = 0;
            self.probes = 0;
            self.reported = false;
        }
        let can_spread = pressure == 0 && errors == 0 && idle <= PACE_IDLE_MAX
            && slack.is_some_and(|bytes| bytes >= 512 << 20);
        if !can_spread { self.bypasses += 1; }
        can_spread
    }

    pub fn next(&mut self, normal: &mut VecDeque<Token>, rt: &mut VecDeque<Token>,
                now: u64, spread: bool) -> Option<(Token, bool)> {
        let g = deadline(normal, IDLE_US);
        let r = deadline(rt, IDLE_US);
        if g.min(r) > now || g.min(r) == u64::MAX { return None; }
        let pop_normal = |q: &mut VecDeque<Token>| q.pop_front().map(|v| (v, false));
        if g <= r { return pop_normal(normal); }
        // The queue contains only chunks of at most MAX_CHUNK. Reserve
        // a full chunk so we never remove a token and have to put it back.
        if spread && now - r < PACE_EXTRA_US &&
            (self.count >= PACE_COUNT || self.bytes > PACE_BYTES - MAX_CHUNK ||
             self.probes >= PACE_PROBES) {
            if !self.reported {
                self.limited_frames += 1;
                self.reported = true;
            }
            if g != u64::MAX && g <= now { return pop_normal(normal); }
            self.limited_calls += 1;
            return None;
        }
        self.probes = self.probes.saturating_add(1);
        rt.pop_front().map(|v| (v, false))
    }

    pub fn accepted(&mut self, bytes: u64) {
        self.count = self.count.saturating_add(1);
        self.bytes = self.bytes.saturating_add(bytes);
        self.peak = self.peak.max(self.count);
        self.scheduled = self.scheduled.saturating_add(bytes);
    }
}

#[cfg(test)]
mod pace_tests {
    use super::*;

    #[test]
    fn pace_is_explicit_and_never_advances_rt() {
        for early in [false, true] {
            for requested in [false, true] {
                let m = Mode::new(early, false).with_pacing(requested);
                assert_eq!(m.pace, requested && !early);
                assert_eq!(m.stats, requested || early);
                assert_eq!(m.separate(true, MAX_CHUNK), requested || early);
                assert!(!m.separate(false, MAX_CHUNK) && !m.separate(true, MAX_CHUNK + 1));
            }
        }
        let (mut p, mut g, mut rt) = (Pace::EMPTY, VecDeque::new(), VecDeque::from([(7, 0, 1)]));
        assert_eq!(p.next(&mut g, &mut rt, 7 + IDLE_US - 1, true), None);
        assert_eq!(p.next(&mut g, &mut rt, 7 + IDLE_US, true), Some(((7, 0, 1), false)));
    }

    #[test]
    fn one_allowance_per_present_including_repeat_sends() {
        let mut p = Pace::EMPTY;
        let mut g = VecDeque::from([(1, 3, 1), (2, 3, 2), (5, 3, 3)]);
        let mut rt = (0..180).map(|i| (0, 7, i)).collect();
        let mut order = Vec::new();
        for _ in 0..4 {
            assert!(p.begin(8, Some(1<<30), 0, 0, 0));
            while let Some(((.., id, i), early)) = p.next(&mut g, &mut rt, 2+IDLE_US, true) {
                assert!(!early);
                if id == 7 { p.accepted(65536); } else { order.push(i); }
            }
        }
        assert_eq!(p.count, PACE_COUNT);
        assert_eq!(rt.len(), 52);
        assert_eq!(order, [1, 2]);
        assert_eq!(g.front(), Some(&(5, 3, 3)));
        assert_eq!(p.limited_frames, 1);
        assert!(p.begin(9, Some(1<<30), 0, 0, 0));
        while let Some(_) = p.next(&mut g, &mut rt, 2+IDLE_US, true) { p.accepted(MAX_CHUNK); }
        assert_eq!(p.bytes, PACE_BYTES);
        assert_eq!(rt.len(), 36);
    }

    #[test]
    fn pressure_stale_samples_and_overdue_tokens_never_trap_work() {
        let mut p = Pace::EMPTY;
        let mut g = VecDeque::new();
        let mut rt = (0..530).map(|i| (i, 7, i as u32)).collect();
        let now = IDLE_US + 999;
        while p.next(&mut g, &mut rt, now, true).is_some() {}
        assert_eq!((p.probes, p.count, p.bytes), (512, 0, 0));
        assert_eq!(rt.len(), 18);
        assert_eq!(p.next(&mut g, &mut rt, IDLE_US + PACE_EXTRA_US + 512, true), Some(((512, 7, 512), false)));
        assert!(p.next(&mut g, &mut rt, IDLE_US + PACE_EXTRA_US + 512, true).is_none());
        let head = Some(512<<20);
        for (slack, level, idle, errors) in [(None,0,0,0), (Some((512<<20)-1),0,0,0),
            (head,1,0,0), (head,4,0,0), (head,0,PACE_IDLE_MAX+1,0), (head,0,0,1)] {
            let spread = p.begin(0, slack, level, idle, errors);
            assert!(!spread);
            assert!(p.next(&mut g, &mut rt, now, spread).is_some());
        }
        assert_eq!(p.bypasses, 6);
    }
}
