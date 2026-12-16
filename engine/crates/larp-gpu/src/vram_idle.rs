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
    pub stats: bool,
}
static SETTINGS: OnceLock<Mode> = OnceLock::new();

// Called before the first resource enters the registry, never from the queue critical section.
pub(super) fn init() {
    SETTINGS.get_or_init(|| {
        let enable = |name| std::env::var(name).as_deref() == Ok("1");
        Mode::new(enable("JJAM_RT_PRESSURE_IDLE"), enable("JJAM_RT_IDLE_STATS"))
    });
}
pub(super) fn mode() -> Mode {
    SETTINGS.get().copied().unwrap_or_default()
}
impl Mode {
    fn new(early: bool, stats: bool) -> Self {
        Self { early, stats: early || stats }
    }
    pub fn separate(self, rt: bool, bytes: u64) -> bool {
        self.early && rt && (1..=MAX_CHUNK).contains(&bytes)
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
