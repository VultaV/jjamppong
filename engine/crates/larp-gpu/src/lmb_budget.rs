//! Observation-only model inspired by larp-more-better v0.5.1 (09feacd),
//! crates/larp-gpu/src/cardmem.rs. No eviction, trim or change in memory policy.
//! All counts are cumulative since startup. One look is a refreshed DXGI
//! sample, not a frame, an allocation, or a read of an already cached sample.
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

static ENABLED: AtomicBool = AtomicBool::new(false);
const SUSTAINED: u64 = 12;
const COOLDOWN: u64 = 30;

/// Called by cardmem::ask before the title starts, outside the LOOK lock.
pub(crate) fn configure() {
    ENABLED.store(std::env::var("JJAM_LMB_REPORT").as_deref() == Ok("1"), Ordering::Relaxed);
}

fn eligible(dedicated: u64) -> bool {
    (10_u64 << 30..=17_u64 << 30).contains(&dedicated)
}

#[derive(Clone, Copy)]
pub(crate) struct Tracker {
    looks: u64,
    invalid: u64,
    over: u64,
    streak: u64,
    max_streak: u64,
    cooldown: u64,
    candidates: u64,
    system: u64,
    used: u64,
    max_over: u64,
}

impl Tracker {
    pub(crate) const EMPTY: Self = Self {
        looks: 0, invalid: 0, over: 0, streak: 0, max_streak: 0, cooldown: 0,
        candidates: 0, system: 0, used: 0, max_over: 0,
    };

    /// LOOK is already locked. Only a relaxed flag load and local arithmetic
    /// are allowed here. Never log, query DXGI or acquire another lock.
    pub(crate) fn observe(&mut self, sample: Option<(u64, u64)>) {
        if ENABLED.load(Ordering::Relaxed) {
            self.record(sample);
        }
    }

    fn record(&mut self, sample: Option<(u64, u64)>) {
        self.looks = self.looks.saturating_add(1);
        let (system, used) = sample.unwrap_or_default();
        if system == 0 {
            // An unavailable reading cannot establish consecutive pressure.
            // Break the streak without claiming relief or aging the cooldown.
            self.invalid = self.invalid.saturating_add(1);
            self.system = 0;
            self.used = 0;
            self.streak = 0;
            return;
        }
        self.system = system;
        self.used = used;
        if used <= system {
            self.streak = 0;
            self.cooldown = self.cooldown.saturating_sub(1);
            return;
        }
        self.over = self.over.saturating_add(1);
        self.max_over = self.max_over.max(used - system);
        self.streak = self.streak.saturating_add(1);
        self.max_streak = self.max_streak.max(self.streak);
        // Match the original cooldown on valid readings. It pauses during
        // the first eleven over-budget looks following a break.
        if self.streak >= SUSTAINED {
            if self.cooldown == 0 {
                self.candidates = self.candidates.saturating_add(1);
                self.cooldown = COOLDOWN;
            } else {
                self.cooldown -= 1;
            }
        }
    }
}

/// Called from the interval reporter. Copy the coherent counters and drop
/// LOOK before querying the physical adapter or formatting a log message.
/// A missed snapshot loses no counts. The next successful report includes them.
pub(crate) fn report() {
    if !ENABLED.load(Ordering::Relaxed) {
        return;
    }
    let Some(s) = crate::cardmem::lmb_snapshot() else {
        tracing::info!("Jjamppong LMB budget unavailable v1");
        return;
    };
    static DEDICATED: OnceLock<u64> = OnceLock::new();
    let dedicated = crate::host::host().map_or(0, |host| *DEDICATED.get_or_init(|| host.adapter_memory()));
    let in_range = eligible(dedicated);
    tracing::info!(
        through = crate::queue::presented(), dedicated, eligible = in_range,
        looks = s.looks, invalid = s.invalid, over = s.over, streak = s.streak,
        max_streak = s.max_streak, cooldown = s.cooldown, candidates = s.candidates,
        would_trim = if in_range { s.candidates } else { 0_u64 },
        system = s.system, used = s.used, max_over = s.max_over,
        "Jjamppong LMB budget v1"
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dedicated_window_uses_physical_capacity() {
        for size in [0, (10 << 30) - 1, (17 << 30) + 1, 24 << 30] {
            assert!(!eligible(size));
        }
        for size in [10 << 30, 16_048 << 20, 17 << 30] {
            assert!(eligible(size));
        }
    }

    #[test]
    fn first_event_at_12_then_30_suppressed_looks() {
        let mut t = Tracker::EMPTY;
        for i in 1..=43 {
            t.record(Some((1024, 1024 + i)));
            assert_eq!(t.candidates, match i { 1..=11 => 0, 12..=42 => 1, _ => 2 });
        }
        assert_eq!((t.looks, t.over, t.max_over, t.max_streak, t.cooldown), (43, 43, 43, 43, 30));
    }

    #[test]
    fn equality_and_missing_samples_break_streak() {
        let mut t = Tracker::EMPTY;
        for sample in [Some((500, 500)), None, Some((0, 900)), Some((1100, 901))] {
            for _ in 0..11 {
                t.record(Some((500, 501)));
            }
            t.record(sample);
            assert_eq!((t.streak, t.candidates), (0, 0));
        }
        assert_eq!((t.looks, t.invalid, t.over, t.max_streak), (48, 2, 44, 11));
        assert_eq!((t.system, t.used, t.max_over), (1100, 901, 1));
    }

    #[test]
    fn resuming_pressure_pauses_the_cooldown_until_sustained() {
        let mut t = Tracker::EMPTY;
        for _ in 0..12 {
            t.record(Some((10, 11)));
        }
        t.record(None);
        assert_eq!((t.streak, t.system, t.used, t.cooldown), (0, 0, 0, 30));
        t.record(Some((10, 9)));
        for _ in 0..11 {
            t.record(Some((10, 11)));
        }
        assert_eq!((t.streak, t.cooldown), (11, 29));
        t.record(Some((10, 11)));
        assert_eq!((t.streak, t.cooldown, t.candidates), (12, 28, 1));
    }
}
