//! RT idle policy. The owning sparse registry validates each token under its original lock.
//! Only class-specific timing and statistics live here. No GPU calls or resource references.
use std::collections::VecDeque;
use std::sync::OnceLock;
use super::IDLE_US;

pub(super) const SHORT_US: u64 = 500_000;
const MAX_BYTES: u64 = 16 << 20;
const MAX_CHUNK: u64 = 1 << 20;
const MAX_EARLY: u32 = 32;
const MAX_PROBES: u32 = 256;
pub(super) type Token = (u64, u64, u32);

#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub(super) struct Mode {
    pub early: bool,
    pub pace: bool,
    pub stats: bool,
}
static SETTINGS: OnceLock<Mode> = OnceLock::new();

// Called before the first resource enters the registry, never from the queue critical section.
pub(super) fn init() {
    SETTINGS.get_or_init(|| {
        let enable = |name| std::env::var(name).as_deref() == Ok("1");
        Mode::new(enable("JJAM_RT_PRESSURE_IDLE"), enable("JJAM_RT_IDLE_STATS"))
            .with_pacing(enable("JJAM_RT_PACE"))
    });
}
pub(super) fn mode() -> Mode {
    SETTINGS.get().copied().unwrap_or_default()
}
impl Mode {
    fn new(early: bool, stats: bool) -> Self {
        Self { early, stats: early || stats, pace: false }
    }
    fn with_pacing(mut self, request: bool) -> Self {
        // Preserve the original 500 ms pressure experiment if requested.
        self.pace = request && !self.early;
        self.stats |= self.pace;
        self
    }
    pub fn separate(self, rt: bool, bytes: u64) -> bool {
        (self.early || self.pace) && rt && (1..=MAX_CHUNK).contains(&bytes)
    }
}

pub(super) fn deadline(q: &VecDeque<Token>, delay: u64) -> u64 {
    q.front().map_or(u64::MAX, |v| v.0.saturating_add(delay))
}
pub(super) fn deadlines(normal: &VecDeque<Token>, rt: &VecDeque<Token>) -> (u64, u64) {
    (deadline(normal, IDLE_US).min(deadline(rt, IDLE_US)), deadline(rt, SHORT_US))
}
pub(super) fn wake(full: u64, short: u64, level: u32) -> u64 {
    if level == 4 { full.min(short) } else { full }
}

#[derive(Default)]
pub(super) struct Batch {
    probes: u32,
    count: u32,
    bytes: u64,
}
impl Batch {
    // Always drain normally expired tokens, even if the optional extra work is capped.
    // Only RT tokens can enter the short path. Check pressure again under the registry lock.
    pub fn pop(&mut self, normal: &mut VecDeque<Token>, rt: &mut VecDeque<Token>,
               now: u64, level: u32) -> Option<(Token, bool)> {
        let full_normal = deadline(normal, IDLE_US);
        let full_rt = deadline(rt, IDLE_US);
        if full_normal.min(full_rt) <= now && full_normal.min(full_rt) != u64::MAX {
            let q = if full_normal <= full_rt { normal } else { rt };
            return q.pop_front().map(|t| (t, false));
        }
        if level != 4 || self.count >= MAX_EARLY || self.probes >= MAX_PROBES
            || self.bytes > MAX_BYTES - MAX_CHUNK
            || rt.front().is_none_or(|t| now.saturating_sub(t.0) < SHORT_US) {
            return None;
        }
        self.probes += 1;
        rt.pop_front().map(|t| (t, true))
    }
    // A stale token costs one probe, never a simulated unmap.
    pub fn accepted(&mut self, bytes: u64) {
        self.count += 1;
        self.bytes += bytes;
    }
}

// Byte counters are cumulative except idle and peak. They describe scheduled mappings.
// Tiles are owned until retirement. Scheduled bytes are never counted as DXGI savings.
#[derive(Default, Clone, Copy, Debug)]
pub(super) struct Stats {
    pub idle: u64,
    pub peak: u64,
    pub entered: u64,
    pub hot: u64,
    pub warm: u64,
    pub late: u64,
    pub expired: u64,
    pub early: u64,
    pub dead: u64,
    pub mapped: u64,
    pub errors: u64,
}
pub(super) const EMPTY: Stats = Stats { idle: 0, peak: 0, entered: 0, hot: 0, warm: 0, late: 0,
    expired: 0, early: 0, dead: 0, mapped: 0, errors: 0 };
impl Stats {
    pub fn enter(&mut self, bytes: u64) {
        self.idle = self.idle.saturating_add(bytes);
        self.peak = self.peak.max(self.idle);
        self.entered = self.entered.saturating_add(bytes);
    }
    fn leave(&mut self, bytes: u64) {
        if self.idle < bytes {
            self.errors = self.errors.saturating_add(1);
        }
        self.idle = self.idle.saturating_sub(bytes);
    }
    pub fn reuse(&mut self, bytes: u64, age: u64) {
        self.leave(bytes);
        let dest = if age < SHORT_US { &mut self.hot }
            else if age < IDLE_US { &mut self.warm } else { &mut self.late };
        *dest = dest.saturating_add(bytes);
    }
    pub fn schedule(&mut self, bytes: u64, early: bool) {
        self.leave(bytes);
        let dest = if early { &mut self.early } else { &mut self.expired };
        *dest = dest.saturating_add(bytes);
    }
    pub fn end(&mut self, bytes: u64) {
        self.leave(bytes);
        self.dead = self.dead.saturating_add(bytes);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mode_is_explicit_and_excludes_geometry_and_oversize() {
        for cfg in [Mode::new(false, false), Mode::new(false, true)] {
            assert!(!cfg.separate(true, 65536));
        }
        let cfg = Mode::new(true, false);
        assert!(cfg.stats);
        assert!(!cfg.separate(false, 65536));
        assert!(!cfg.separate(true, 0));
        assert!(!cfg.separate(true, MAX_CHUNK + 1));
        assert!(cfg.separate(true, 65536) && cfg.separate(true, MAX_CHUNK));
    }
    #[test]
    fn wake_on_pressure_entry_recheck_on_recovery() {
        let mut normal = VecDeque::from([(0, 7, 0)]);
        let mut rt = VecDeque::from([(99, 8, 0)]);
        let (full, short) = deadlines(&normal, &rt);
        assert_eq!((full, short), (IDLE_US, 99 + SHORT_US));
        for level in [0, 1, 2, 3, 5] { assert_eq!(wake(full, short, level), full); }
        assert_eq!(wake(full, short, 4), short);
        let mut batch = Batch::default();
        assert_eq!(batch.pop(&mut normal, &mut rt, short - 1, 4), None);
        assert_eq!(batch.pop(&mut normal, &mut rt, short, 3), None);
        assert_eq!(batch.pop(&mut normal, &mut rt, short, 4), Some(((99, 8, 0), true)));
        assert_eq!(deadlines(&normal, &rt), (full, u64::MAX));
        assert_eq!(batch.pop(&mut normal, &mut rt, full, 4), Some(((0, 7, 0), false)));
        assert_eq!(deadlines(&normal, &rt), (u64::MAX, u64::MAX));
    }
    #[test]
    fn bounded_bursts_and_stale_work_never_delay_due_geometry() {
        for (size, n) in [(MAX_CHUNK, 16), (65536, 32)] {
            let mut batch = Batch::default();
            let mut rt = (0..400).map(|idx| (1_800_000, 2, idx)).collect();
            let mut normal = VecDeque::new();
            for idx in 0..n {
                assert_eq!(batch.pop(&mut normal, &mut rt, 2_300_000, 4), Some(((1_800_000, 2, idx), true)));
                batch.accepted(size);
            }
            assert_eq!(batch.pop(&mut normal, &mut rt, 2_300_000, 4), None);
            normal.push_back((1, 3, 1));
            assert_eq!(batch.pop(&mut normal, &mut rt, 2_300_000, 4), Some(((1, 3, 1), false)));
            assert_eq!(batch.pop(&mut normal, &mut rt, 3_800_000, 3), Some(((1_800_000, 2, n), false)));
            let mut stale = Batch::default();
            for _ in 0..MAX_PROBES { assert!(stale.pop(&mut normal, &mut rt, 2_300_000, 4).is_some()); }
            assert_eq!(stale.pop(&mut normal, &mut rt, 2_300_000, 4), None);
            assert_eq!((stale.count, stale.bytes), (0, 0));
        }
    }
    #[test]
    fn age_boundaries_and_conservation() {
        let mut row = EMPTY;
        for size in 1..=6 { row.enter(size); }
        row.reuse(1, SHORT_US - 1);
        row.reuse(2, SHORT_US);
        row.reuse(3, IDLE_US);
        row.schedule(4, true);
        row.schedule(5, false);
        row.end(6);
        assert_eq!((row.hot, row.warm, row.late, row.early, row.expired, row.dead), (1,2,3,4,5,6));
        assert_eq!((row.idle, row.peak, row.entered, row.errors), (0, 21, 21, 0));
        row.end(1);
        assert_eq!((row.idle, row.errors), (0, 1));
    }
    #[test]
    fn clock_wrap_cannot_trigger_early_release() {
        let mut normal = VecDeque::from([(u64::MAX - 1, 1, 2)]);
        let mut rt = normal.clone();
        assert_eq!(deadlines(&normal, &rt), (u64::MAX, u64::MAX));
        assert_eq!(Batch::default().pop(&mut normal, &mut rt, 20, 4), None);
    }
    #[test]
    fn differential_fifo_pressure_trace() {
        // Independent unsplit reference. Randomized arrival times include simultaneous drops.
        for split in [false, true] {
            let mut state = 17u64;
            let mut rand = || { state = state.wrapping_mul(6364136223846793005).wrapping_add(1); state >> 32 };
            let (mut normal, mut rt, mut all) = (VecDeque::new(), VecDeque::new(), Vec::new());
            let mut now = 0;
            for frame in 0..4096 {
                now += rand() % 75000;
                for i in 0..(rand() % 5) {
                    let tag = split && rand() % 2 == 0;
                    let token = (now, frame, i as u32);
                    if tag { rt.push_back(token); } else { normal.push_back(token); }
                    all.push((tag, token));
                }
                let level = (rand() % 5) as u32;
                let mut batch = Batch::default();
                let mut seen = 0;
                loop {
                    let next = all.iter().enumerate()
                        .filter(|(_, (tag, t))| now >= t.0 + IDLE_US ||
                            (*tag && level == 4 && now >= t.0 + SHORT_US && seen < 16))
                        .min_by_key(|(_, (tag, t))| (now < t.0 + IDLE_US, t.0, *tag))
                        .map(|(i, _)| i);
                    let expected = next.map(|i| {
                        let (_, t) = all.remove(i);
                        (t, now < t.0 + IDLE_US)
                    });
                    assert_eq!(batch.pop(&mut normal, &mut rt, now, level), expected);
                    match expected {
                        None => break,
                        Some((_, true)) => { seen += 1; batch.accepted(MAX_CHUNK); }
                        _ => {}
                    }
                }
            }
        }
    }
}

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
