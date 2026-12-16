//! Experimental GPU lifetime counters for the existing final COM release paths.
//! Only bookkeeping under LEDGER. Never wait on a fence, take a driver reference,
//! allocate, resolve settings or log while holding this lock. No addresses retained.
use super::{Place, Pool};
use std::sync::{Mutex, OnceLock};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(usize)]
pub(crate) enum Class {
    Target,
    Depth,
    Storage,
    Sampled,
    Twin,
    Plane,
    Transfer,
    CopyBuffer,
    CopyPiece,
    CopyHeap,
    AliasHeap,
}
const CLASSES: [Class; 11] = [
    Class::Target,
    Class::Depth,
    Class::Storage,
    Class::Sampled,
    Class::Twin,
    Class::Plane,
    Class::Transfer,
    Class::CopyBuffer,
    Class::CopyPiece,
    Class::CopyHeap,
    Class::AliasHeap,
];

pub(crate) fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("JJAM_RESIDENCY_REPORT").as_deref() == Ok("1"))
}

pub(crate) fn buffer(pool: Pool, piece: bool) -> Option<Class> {
    match pool {
        Pool::Textures => Some(Class::Transfer),
        Pool::Copies => Some(if piece {
            Class::CopyPiece
        } else {
            Class::CopyBuffer
        }),
        _ => None,
    }
}
pub(crate) fn texture(depth: bool, target: bool, storage: bool) -> Class {
    if depth {
        Class::Depth
    } else if target {
        Class::Target
    } else if storage {
        Class::Storage
    } else {
        Class::Sampled
    }
}

const AGE: usize = 10;
#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
struct Row {
    alive: u64,
    born: u64,
    gone: u64,
    // Birth cohort 0 covers events since the previous summary. The last
    // cohort absorbs everything alive for ten or more checkpoint crossings.
    bytes: [u64; AGE + 1],
}
impl Row {
    fn age(&mut self) {
        let old = self.bytes[AGE];
        self.bytes.copy_within(..AGE, 1);
        self.bytes[AGE] += old;
        self.bytes[0] = 0;
    }
    fn live(&self) -> u64 {
        self.bytes.iter().sum()
    }
}

#[derive(Default)]
struct Ledger {
    cycle: u32,
    rows: [Row; CLASSES.len()],
    errors: u64,
}
// The compact token fits in existing COM struct padding. 0 means excluded.
#[derive(Debug)]
pub(crate) struct Ticket(u32);
impl Ledger {
    fn add(&mut self, class: Class, bytes: u64) -> Ticket {
        if bytes == 0 || bytes > 1 << 48 || self.cycle >= u32::MAX >> 4 {
            self.errors += 1;
            return Ticket(0);
        }
        let r = &mut self.rows[class as usize];
        r.bytes[0] += bytes;
        r.born += bytes;
        r.alive += 1;
        Ticket((self.cycle << 4) | (class as u32 + 1))
    }
    fn remove(&mut self, t: Ticket, bytes: u64) {
        let i = (t.0 & 15).wrapping_sub(1) as usize;
        let Some(steps) = self.cycle.checked_sub(t.0 >> 4) else {
            self.errors += 1;
            return;
        };
        let Some(row) = self.rows.get_mut(i) else {
            self.errors += 1;
            return;
        };
        let n = &mut row.bytes[AGE.min(steps as usize)];
        if row.alive == 0 || bytes > *n || bytes == 0 {
            self.errors += 1;
            return;
        }
        *n -= bytes;
        row.gone += bytes;
        row.alive -= 1;
    }
    fn sample(&mut self) -> (u32, [Row; CLASSES.len()], u64) {
        let sample = (self.cycle, self.rows, self.errors);
        self.cycle = self.cycle.saturating_add(1);
        for row in &mut self.rows {
            row.age()
        }
        sample
    }
}
static LEDGER: Mutex<Ledger> = Mutex::new(Ledger {
    cycle: 0,
    rows: [Row {
        alive: 0,
        born: 0,
        gone: 0,
        bytes: [0; AGE + 1],
    }; CLASSES.len()],
    errors: 0,
});

pub(crate) fn begin(class: Option<Class>, place: Place, bytes: u64) -> Ticket {
    if let Some(class) = class
        && place == Place::Card
        && enabled()
    {
        return LEDGER
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .add(class, bytes);
    }
    Ticket(0)
}
pub(crate) fn finish(t: Ticket, bytes: u64) {
    if t.0 != 0 {
        LEDGER
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(t, bytes)
    }
}
pub(crate) fn report(account: &super::Account) {
    if !enabled() {
        return;
    }
    let (cycle, rows, errors) = LEDGER.lock().unwrap_or_else(|e| e.into_inner()).sample();
    let card = |p: Pool| account.pools[p as usize][Place::Card as usize];
    let [owned, owned_bytes, windows] = crate::shadow::owned_copies();
    let mapped = crate::shadow::MAPPED[0].load(std::sync::atomic::Ordering::Relaxed);
    tracing::info!(
        cycle,
        errors,
        textures = card(Pool::Textures),
        copies = card(Pool::Copies),
        alias = card(Pool::AliasPool),
        mapped,
        owned,
        owned_bytes,
        windows,
        "Jjamppong memory checkpoint"
    );
    for (class, r) in CLASSES.into_iter().zip(rows) {
        let live = r.live();
        tracing::info!(
            cycle,
            ?class,
            objects = r.alive,
            born = r.born,
            gone = r.gone,
            live,
            crossed = live - r.bytes[0],
            old = r.bytes[AGE],
            "Jjamppong memory age"
        );
    }
    crate::ownedslab::report_residency();
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn overlapping_age_cohorts_do_not_mix_or_charge_old_releases_to_new_copies() {
        let mut l = Ledger::default();
        let a = l.add(Class::CopyHeap, 12);
        l.sample();
        let b = l.add(Class::CopyHeap, 18);
        let c = l.add(Class::Plane, 7);
        l.sample();
        assert_eq!(l.rows[Class::CopyHeap as usize].bytes[..3], [0, 18, 12]);
        l.remove(b, 18);
        for _ in 0..100 {
            l.sample();
        }
        let d = l.add(Class::CopyHeap, 31);
        assert_eq!(l.rows[Class::CopyHeap as usize].bytes[AGE], 12);
        l.remove(a, 12);
        assert_eq!(l.rows[Class::CopyHeap as usize].bytes[0], 31);
        l.remove(c, 7);
        l.remove(d, 31);
        assert_eq!(l.errors, 0);
        assert!(
            l.rows
                .iter()
                .all(|r| r.live() == 0 && r.born == r.gone && r.alive == 0)
        );
    }
    #[test]
    fn disabled_and_non_card_entries_do_not_touch_the_ledger() {
        assert_eq!(begin(Some(Class::CopyPiece), Place::Pc, 4096).0, 0);
        assert_eq!(begin(None, Place::Card, 4096).0, 0);
        assert_eq!(buffer(Pool::RayTracing, true), None);
        assert_eq!(buffer(Pool::Copies, false), Some(Class::CopyBuffer));
        assert_eq!(buffer(Pool::Copies, true), Some(Class::CopyPiece));
        assert_eq!(texture(true, true, true), Class::Depth);
        assert_eq!(texture(false, true, true), Class::Target);
        assert_eq!(texture(false, false, true), Class::Storage);
        assert_eq!(texture(false, false, false), Class::Sampled);
    }
    #[test]
    fn invalid_bytes_and_unmatched_release_make_evidence_ineligible() {
        let mut l = Ledger::default();
        assert_eq!(l.add(Class::Twin, u64::MAX).0, 0);
        let t = l.add(Class::Plane, 17);
        l.remove(t, 18);
        assert_eq!(l.errors, 2);
        assert_eq!(l.rows[Class::Plane as usize].live(), 17);
    }
    #[test]
    fn lifetime_totals_match_an_independent_rolling_population() {
        let mut l = Ledger::default();
        let mut set = vec![];
        for i in 0..5000u32 {
            let size = ((i * 137) % 317 + 1) as u64 * 65536;
            let idx = i as usize % CLASSES.len();
            set.push((l.add(CLASSES[idx], size), idx, l.cycle, size));
            if i % 8 != 0 {
                let (t, _, _, s) = set.swap_remove(i as usize * 103 % set.len());
                l.remove(t, s);
            }
            if i % 17 == 0 {
                let (cycle, rows, errors) = l.sample();
                assert_eq!(errors, 0);
                let mut check = [[0; AGE + 1]; CLASSES.len()];
                for (_, j, birth, n) in &set {
                    check[*j][AGE.min((cycle - birth) as usize)] += n
                }
                for (r, actual) in rows.iter().zip(check) {
                    assert_eq!(r.bytes, actual);
                    assert_eq!(r.live(), r.born - r.gone);
                }
            }
        }
    }
}
