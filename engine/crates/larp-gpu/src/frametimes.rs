//! Jjamppong, 2026-12-14. Adapted from VGLALALA/vodka-rdna 20b03d5
//! (ReVictory-RDNA). Microseconds between presents, one unsigned value per line.
//! Each launch gets a new file. Never truncate an older run or mix two runs.

use std::io::{BufWriter, Write};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

struct Recorder<W> {
    out: W,
    last: Instant,
}

impl<W: Write> Recorder<W> {
    fn sample(&mut self, us: u32, now: Instant) -> std::io::Result<()> {
        writeln!(self.out, "{us}")?;
        if now.saturating_duration_since(self.last) >= Duration::from_secs(1) {
            self.out.flush()?;
            self.last = now;
        }
        Ok(())
    }
}

type FileRecorder = Recorder<BufWriter<std::fs::File>>;

// JLVI c2f6d7f (2026-12-14): preserve time order until the pairwise
// metrics have been calculated. Reuse Meter's own interval buffer.
fn pacing(us: &[u32]) -> (f64, f64) {
    if us.len() < 2 {
        return (0.0, 0.0);
    }
    let mean = us.iter().map(|&x| f64::from(x)).sum::<f64>() / us.len() as f64;
    let mut jumps = 0_u64;
    let mut spread = (f64::from(us[0]) - mean).powi(2);
    let mut together = 0.0;
    for w in us.windows(2) {
        jumps += u64::from(2 * u64::from(w[0].max(w[1])) > 3 * u64::from(w[0].min(w[1])));
        let y = f64::from(w[1]) - mean;
        spread += y * y;
        together += (f64::from(w[0]) - mean) * y;
    }
    (
        jumps as f64 / (us.len() - 1) as f64,
        if spread > 0.0 { together / spread } else { 0.0 },
    )
}

pub(crate) fn report(us: &[u32]) {
    let (jump15, ac1) = pacing(us);
    let over = us.iter().filter(|&&x| x > 16_667).count();
    tracing::info!(
        intervals = us.len(),
        over_16667us = over,
        jump15 = format_args!("{jump15:.4}"),
        ac1 = format_args!("{ac1:.4}"),
        "Jjamppong title present intervals"
    );
}

pub(crate) fn note(us: u32) {
    static STATE: OnceLock<Option<Mutex<Option<FileRecorder>>>> = OnceLock::new();
    let Some(lock) = STATE.get_or_init(|| {
        let path = std::env::var_os("LARP_FRAMETIMES").filter(|s| !s.is_empty())?;
        match std::fs::File::create_new(path) {
            Ok(file) => Some(Mutex::new(Some(Recorder {
                out: BufWriter::new(file),
                last: Instant::now(),
            }))),
            Err(e) => {
                tracing::warn!(%e, "frame interval log unavailable");
                None
            }
        }
    }) else {
        return;
    };
    let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(recorder) = state.as_mut()
        && let Err(e) = recorder.sample(us, Instant::now())
    {
        *state = None;
        tracing::warn!(%e, "frame interval logging stopped");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jjamppong_pacing_keeps_order_and_handles_large_intervals() {
        assert_eq!(pacing(&[]), (0.0, 0.0));
        assert_eq!(pacing(&[16_666; 5]), (0.0, 0.0));
        assert_eq!(pacing(&[10, 15, 10, 15]), (0.0, -0.75));
        assert_eq!(pacing(&[10, 16, 10, 16]), (1.0, -0.75));
        assert_eq!(pacing(&[0, u32::MAX]).0, 1.0);
    }

    #[test]
    fn jjamppong_interval_log_uses_microseconds_and_periodic_flush() {
        let start = Instant::now();
        let mut r = Recorder {
            out: BufWriter::new(Vec::new()),
            last: start,
        };
        r.sample(16_667, start).unwrap();
        assert!(r.out.get_ref().is_empty());
        r.sample(32_401, start + Duration::from_secs(1)).unwrap();
        assert_eq!(r.out.get_ref(), b"16667\n32401\n");
    }
}
