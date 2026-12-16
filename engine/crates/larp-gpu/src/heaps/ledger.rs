//! Captures a bounded prefix of detached 4 MiB heaps when JJAM_TILE_LOG=1.
//! Tickets are unique. Readers skip in-progress rows and never wait for a producer.
//! Dropped records the pool's CPU reference only. Other COM owners can outlive it.
use std::sync::{
    OnceLock,
    atomic::{AtomicU64, Ordering::Relaxed},
};

const CAP: usize = 1024;
static LEDGER: Ledger<CAP> = Ledger::new();

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Step {
    Held,
    Busy,
    Full,
    Pressure,
    Stale,
    Off,
    Nonempty,
    Trim,
    Drain,
    Dropped,
}

#[derive(Clone, Copy, Debug)]
struct Row {
    generation: u64,
    step: Step,
    us: u64,
    frame: u64,
    started: u64,
    finished: u64,
    signal: Option<[u64; 2]>,
    // Held: required submission and starting present. Drain: exact sweep inputs.
    gate: [u64; 2],
}
struct Ledger<const N: usize> {
    next: AtomicU64,
    slots: [OnceLock<Row>; N],
}
impl<const N: usize> Ledger<N> {
    const fn new() -> Self {
        Self {
            next: AtomicU64::new(0),
            slots: [const { OnceLock::new() }; N],
        }
    }
    fn add(&self, f: impl FnOnce() -> Row) {
        let i = self.next.fetch_add(1, Relaxed);
        if i < N as u64 {
            // Only the producer that reserved i may write this cell, ever.
            let _ = self.slots[i as usize].set(f());
        }
    }
    fn summary(&self, focus_gen: Option<u64>) -> String {
        use std::fmt::Write;
        let issued = self.next.load(Relaxed);
        let n = issued.min(N as u64) as usize;
        let mut holes = 0;
        let mut matches = 0;
        let mut body = String::new();
        for (i, slot) in self.slots[..n].iter().enumerate() {
            let Some(r) = slot.get() else {
                holes += 1;
                continue;
            };
            if let Some(g) = focus_gen {
                if r.generation != g {
                    continue;
                }
            } else if i + 6 < n {
                continue;
            }
            let _ = write!(
                body,
                "{}{}:{}:{:?}:{}:{}:{}:{}:",
                if matches == 0 { "" } else { "," },
                i + 1,
                r.generation,
                r.step,
                r.us,
                r.frame,
                r.started,
                r.finished
            );
            if let Some([a, b]) = r.signal {
                let _ = write!(body, "{a}:{b}");
            } else {
                body.push_str("-:-");
            }
            let _ = write!(body, ":{}:{}", r.gate[0], r.gate[1]);
            matches += 1;
        }
        let focus = focus_gen
            .map(|x| x.to_string())
            .unwrap_or_else(|| "tail".into());
        format!(
            "focus={focus} issued={issued} holes={holes} overflow={} count={matches} rows=[{body}]",
            issued - n as u64
        )
    }
}

pub(super) fn mark(generation: u64, step: Step, gate: [u64; 2]) {
    if !crate::tile_log::active() {
        return;
    }
    LEDGER.add(|| {
        let finished = crate::host::finished();
        let started = crate::host::started();
        Row {
            generation,
            step,
            us: crate::host::now_us(),
            frame: crate::queue::presented(),
            started,
            finished,
            signal: crate::host::fixed_signals(),
            gate,
        }
    });
}

fn fixed_generations(text: &str) -> impl Iterator<Item = u64> + '_ {
    text.split("placed buffer heap CardTilesFixed gen=")
        .skip(1)
        .filter_map(|tail| {
            let (id, _) = tail.split_once(" bytes=4194304 (heap)")?;
            if id.is_empty() || id.len() > 20 || !id.bytes().all(|c| c.is_ascii_digit()) {
                return None;
            }
            id.parse().ok().filter(|&x| x != 0)
        })
}

// Run only on removal. No driver calls, pool locks, waits or SAID dependency.
// Keep raw DRED and the original v2 tile journal intact for their existing decoders.
pub(crate) fn emit(source: &str, text: &str) {
    if LEDGER.next.load(Relaxed) == 0 && !crate::tile_log::active() {
        return;
    }
    let mut seen = [0; 4];
    let mut n = 0;
    for g in fixed_generations(text) {
        if seen.contains(&g) {
            continue;
        }
        if n == seen.len() {
            tracing::error!("Jjamppong fixed v1 source={source} extra_generations=1");
            break;
        }
        seen[n] = g;
        n += 1;
        tracing::error!(
            "Jjamppong fixed v1 source={source} {}",
            LEDGER.summary(Some(g))
        );
    }
    if n == 0 {
        tracing::error!(
            "Jjamppong fixed v1 source={source} {}",
            LEDGER.summary(None)
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn row(generation: u64, step: Step) -> Row {
        Row {
            generation,
            step,
            us: 20,
            frame: 100,
            started: 16,
            finished: 12,
            signal: Some([119, 51]),
            gate: [15, 98],
        }
    }
    #[test]
    fn focus_is_not_a_tail_or_a_substring() {
        let l = Ledger::<12>::new();
        l.add(|| row(44, Step::Held));
        for _ in 0..7 {
            l.add(|| row(444, Step::Off));
        }
        l.add(|| row(44, Step::Drain));
        l.add(|| row(44, Step::Dropped));
        let s = l.summary(Some(44));
        assert_eq!(
            s,
            "focus=44 issued=10 holes=0 overflow=0 count=3 rows=[1:44:Held:20:100:16:12:119:51:15:98,9:44:Drain:20:100:16:12:119:51:15:98,10:44:Dropped:20:100:16:12:119:51:15:98]"
        );
        assert!(l.summary(None).contains("count=6 rows=[5:444:Off"));
        assert!(l.summary(Some(4)).ends_with("count=0 rows=[]"));
    }
    #[test]
    fn no_wait_for_unpublished_row_or_reuse_after_overflow() {
        let l = Ledger::<2>::new();
        l.add(|| {
            l.add(|| row(45, Step::Trim));
            assert!(
                l.summary(Some(44))
                    .contains("issued=2 holes=1 overflow=0 count=0")
            );
            row(44, Step::Busy)
        });
        l.add(|| panic!("full ledger must never sample"));
        assert!(
            l.summary(Some(44))
                .contains("issued=3 holes=0 overflow=1 count=1 rows=[1:44:Busy:")
        );
    }
    #[test]
    fn multiple_writers_never_overwrite_a_ticket() {
        let l = Ledger::<64>::new();
        std::thread::scope(|scope| {
            for i in 1..=8 {
                let l = &l;
                scope.spawn(move || {
                    for _ in 0..8 {
                        l.add(|| row(i, Step::Dropped));
                    }
                });
            }
        });
        for i in 1..=8 {
            assert!(
                l.summary(Some(i))
                    .contains("issued=64 holes=0 overflow=0 count=8")
            );
        }
    }
    #[test]
    fn exact_dred_generation_and_size() {
        let p = "placed buffer heap CardTilesFixed gen=";
        let line = format!(
            "{p}44 bytes=4194304 (heap); {p}45 bytes=4000 (heap); {p}7a bytes=4194304 (heap); {p}33 bytes=4194304 (heap)"
        );
        assert_eq!(fixed_generations(&line).collect::<Vec<_>>(), vec![44, 33]);
        assert_eq!(
            fixed_generations("placed buffer heap Card gen=44 bytes=4194304 (heap)").count(),
            0
        );
    }
}
