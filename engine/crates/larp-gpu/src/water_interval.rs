//! Independent implementation of a release interval report, motivated by
//! Mothercore v0.3.1. No counter drains, GPU reads, extra DXGI calls or waits.
//! RT counts cover commands on the CPU. P_DROPPED covers site-table entries only.
use std::time::Instant;

#[derive(Default)]
pub(crate) struct Window {
    begin: Option<(Instant, [u64; 7])>,
    frames: u64,
    waits: [u64; 3],
    max_us: u32,
    slow: u64,
}

fn delta(old: [u64; 7], new: [u64; 7]) -> Option<[u64; 7]> {
    let mut out = [0; 7];
    for i in 0..7 {
        out[i] = new[i].checked_sub(old[i])?;
    }
    Some(out)
}

impl Window {
    pub(crate) fn configured() -> Option<Self> {
        // Diagnostic builds have a separate reporter that resets these counts.
        (!cfg!(feature = "diagnostics") && std::env::var("JJAM_WATER_REPORT").as_deref() == Ok("1"))
            .then(Self::default)
    }

    fn accumulate(&mut self, dt: u32, waits: [u64; 3]) {
        self.frames += 1;
        self.max_us = self.max_us.max(dt);
        self.slow += u64::from(dt > 100_000);
        for (out, value) in self.waits.iter_mut().zip(waits) {
            *out = out.saturating_add(value);
        }
    }

    pub(crate) fn sample(&mut self, start: Instant, now: Instant, dt: u32, waits: [u64; 3], timed: bool) {
        // The first counter snapshot is at the end of the first observed
        // interval, so exclude that interval from both counts and time.
        let Some((begin, previous)) = self.begin else {
            self.begin = Some((now, crate::rt::water_counts()));
        crate::list::c56obs::report(true);
            return;
        };
        debug_assert!(start >= begin);
        self.accumulate(dt, waits);
        let elapsed = now.saturating_duration_since(begin);
        if elapsed.as_secs() < 10 {
            return;
        }
        crate::lmb_budget::report();
        crate::list::c56obs::report(false);
        let next = crate::rt::water_counts();
        let counters = delta(previous, next);
        let [builds, updates, tops, rehydrates, copies, refused, site_drops] = counters.unwrap_or_default();
        let [present_us, gpu_wait_us, pso_wait_us] = self.waits;
        let mem = crate::cardmem::water_snapshot();
        let (budget_frame, used, budget) = mem.unwrap_or_default();
        tracing::info!(
            through = crate::queue::presented(), elapsed_us = elapsed.as_micros() as u64, frames = self.frames,
            max_us = self.max_us, over100 = self.slow, timed, present_us, gpu_wait_us, pso_wait_us,
            rt_valid = counters.is_some(), builds, updates, tops, rehydrates, copies, refused, site_drops,
            memory_valid = mem.is_some(), budget_frame, used, budget,
            "Jjamppong water interval v1"
        );
        *self = Self { begin: Some((now, next)), ..Self::default() };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_delta_on_reset() {
        assert_eq!(delta([1; 7], [4; 7]), Some([3; 7]));
        for i in 0..7 {
            let mut next = [2; 7];
            next[i] = 0;
            assert_eq!(delta([1; 7], next), None);
        }
    }

    #[test]
    fn waits_remain_separate_and_long_intervals_are_kept() {
        let mut w = Window::default();
        w.accumulate(100_000, [0, 500, 2]);
        w.accumulate(393_462, [700, 389_100, 0]);
        assert_eq!((w.frames, w.max_us, w.slow), (2, 393_462, 1));
        assert_eq!(w.waits, [700, 389_600, 2]);
    }
}
