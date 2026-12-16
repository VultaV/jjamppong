//! Optional, bounded second look at expired RT mappings while submissions overlap.
//! Queue metadata only. The owner stays in Entry.chunks until the normal NULL path.
//! The extra grace is a diagnostic, never a fence or proof of GPU completion.
use super::{Class, vram_idle::Token};
use std::{collections::VecDeque, sync::OnceLock};

const CAP: usize = 256;
const MAX_BYTES: u64 = 64 << 20;
const MIN_SLACK: u64 = (512 << 20) + MAX_BYTES;
const MAX_US: u64 = 150_000;
static ENABLE: OnceLock<bool> = OnceLock::new();

pub(super) fn init() {
    ENABLE.get_or_init(|| {
        let m = super::vram_idle::mode();
        !m.early && !m.pace && std::env::var("JJAM_RT_MAPPED_HOLD").as_deref() == Ok("1")
    });
}
pub(super) fn enabled() -> bool {
    ENABLE.get().copied().unwrap_or(false)
}

#[derive(Clone, Copy)]
struct Sample {
    at: u64,
    started: u64,
    finished: u64,
    frame: u64,
    level: u32,
    slack: Option<u64>,
}
impl Sample {
    fn sample(now: u64) -> Self {
        #[cfg(all(test, windows))]
        if let Some(s) = INJECT.get() {
            return s;
        }
        let finished = crate::host::finished();
        let started = crate::host::started();
        Self {
            at: now,
            started,
            finished,
            frame: crate::queue::presented(),
            level: super::idle_pressure(),
            slack: crate::cardmem::rt_idle_slack(),
        }
    }
    fn room(self) -> bool {
        self.level == 0 && self.slack.is_some_and(|v| v >= MIN_SLACK)
    }
}
const GROUPS: usize = 16; // At most sixteen distinct 4 MiB heap generations in the queue.
struct Waiting {
    group: usize,
    token: Token,
    bytes: u64,
    started: u64,
    frame: u64,
    at: u64,
}
#[derive(Clone, Copy, Debug, Default)]
struct Stats {
    offered: u64,
    held: u64,
    ready: u64,
    timed: u64,
    flushed: u64,
    bypass_pressure: u64,
    bypass_stale: u64,
    bypass_shallow: u64,
    full: u64,
    cancelled: u64,
    unmapped: u64,
    peak: u64,
    max_groups: usize,
    group_full: u64,
}
#[derive(Default)]
pub(super) struct Grace {
    queue: VecDeque<Waiting>,
    owners: [(u64, u16); GROUPS],
    bytes: u64,
    stats: Stats,
}
impl Grace {
    pub(super) const fn empty() -> Self {
        Self {
            queue: VecDeque::new(),
            owners: [(0, 0); GROUPS],
            bytes: 0,
            stats: Stats {
                offered: 0,
                held: 0,
                ready: 0,
                timed: 0,
                flushed: 0,
                bypass_pressure: 0,
                bypass_stale: 0,
                bypass_shallow: 0,
                full: 0,
                cancelled: 0,
                unmapped: 0,
                peak: 0,
                max_groups: 0,
                group_full: 0,
            },
        }
    }
    pub(super) fn pending(&self) -> bool {
        !self.queue.is_empty()
    }
    #[cfg(test)]
    fn push(&mut self, t: Token, bytes: u64, s: Sample) -> bool {
        self.admit(t, bytes, s, 1)
    }
    fn admit(&mut self, t: Token, bytes: u64, s: Sample, generation: u64) -> bool {
        let c = &mut self.stats;
        c.offered += 1;
        if s.slack.is_none() {
            c.bypass_stale += 1;
            return false;
        }
        if !s.room() {
            c.bypass_pressure += 1;
            return false;
        }
        // The current send can already own the latest submission. Require another outstanding one.
        if s.started.saturating_sub(s.finished) < 2 {
            c.bypass_shallow += 1;
            return false;
        }
        if self.queue.len() >= CAP || bytes == 0 || bytes > MAX_BYTES - self.bytes {
            c.full += 1;
            return false;
        }
        let Some(i) = self.owners.iter().position(|&(id, n)| n > 0 && id == generation)
            .or_else(|| self.owners.iter().position(|&(_, n)| n == 0)) else {
            c.group_full += 1;
            return false;
        };
        let count = self.owners[i].1;
        self.owners[i] = (generation, count + 1);
        if count == 0 {
            c.max_groups = c.max_groups.max(self.owners.iter().filter(|slot| slot.1 > 0).count());
        }
        self.queue.push_back(Waiting {
            group: i,
            token: t,
            bytes,
            started: s.started,
            frame: s.frame,
            at: s.at,
        });
        self.bytes += bytes;
        c.peak = c.peak.max(self.bytes);
        c.held += 1;
        true
    }
    fn pop(&mut self, s: Sample) -> Option<Token> {
        let row = self.queue.front()?;
        // One snapshot per send. Do not chase the moving STARTED counter.
        if !s.room() {
            self.stats.flushed += 1;
        } else if s.finished >= row.started && s.frame.saturating_sub(row.frame) >= 2 {
            self.stats.ready += 1;
        } else if s.at.saturating_sub(row.at) >= MAX_US {
            self.stats.timed += 1;
        } else {
            return None;
        }
        let row = self.queue.pop_front()?;
        self.owners[row.group].1 -= 1;
        self.bytes -= row.bytes;
        Some(row.token)
    }
}

// A batch lives under SPARSE and owns no driver references. Lazy sampling avoids touching
// memory telemetry on ordinary sends. Initial and deferred tokens share the same recheck.
pub(super) struct Pass<'a> {
    grace: &'a mut Grace,
    active: bool,
    now: u64,
    sample: Option<Sample>,
}
impl<'a> Pass<'a> {
    pub(super) fn new(grace: &'a mut Grace, now: u64) -> Self {
        Self {
            grace,
            active: enabled(),
            now,
            sample: None,
        }
    }
    fn current(&mut self) -> Sample {
        *self.sample.get_or_insert_with(|| Sample::sample(self.now))
    }
    pub(super) fn next(&mut self) -> Option<Token> {
        if !self.grace.pending() {
            return None;
        }
        let s = self.current();
        self.grace.pop(s)
    }
    pub(super) fn defer(&mut self, t: Token, class: Class, bytes: u64, key: impl FnOnce() -> Option<u64>) -> bool {
        if !self.active || class == Class::Geometry || !matches!(bytes, 65536 | 1048576) {
            return false;
        }
        let Some(generation) = key() else { return false; };
        let s = self.current();
        self.grace.admit(t, bytes, s, generation)
    }
    pub(super) fn rechecked(&mut self, valid: bool) {
        if valid {
            self.grace.stats.unmapped += 1;
        } else {
            self.grace.stats.cancelled += 1;
        }
    }
}
pub(crate) fn report() {
    if !enabled() {
        return;
    }
    let Ok(r) = super::SPARSE.try_lock() else {
        return;
    };
    let g = &r.grace;
    let (n, bytes, c) = (g.queue.len(), g.bytes, g.stats);
    let groups = g.owners.iter().filter(|slot| slot.1 > 0).count();
    drop(r);
    tracing::info!(
        "Jjamppong mapped v2 groups={groups} peak_groups={} group_full={} pending={n} bytes={bytes} offered={} held={} ready={} timed={} flushed={} pressure={} stale={} shallow={} full={} cancelled={} unmapped={} peak={}",
        c.max_groups,
        c.group_full,
        c.offered,
        c.held,
        c.ready,
        c.timed,
        c.flushed,
        c.bypass_pressure,
        c.bypass_stale,
        c.bypass_shallow,
        c.full,
        c.cancelled,
        c.unmapped,
        c.peak
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    fn admit() -> Sample {
        Sample {
            at: 2_000_000,
            started: 8813,
            finished: 8807,
            frame: 2061,
            level: 0,
            slack: Some(MIN_SLACK),
        }
    }
    #[test]
    fn anchors_on_offer_not_latest_submission() {
        let mut g = Grace::default();
        let a = admit();
        let t = (0, 4, 5);
        assert!(g.push(t, 65536, a));
        let mut b = Sample {
            frame: 2063,
            started: 8861,
            finished: 8812,
            ..a
        };
        assert!(g.pop(b).is_none());
        b.finished = 8813;
        b.frame = 2062;
        assert!(g.pop(b).is_none());
        b.frame = 2063;
        assert_eq!(g.pop(b), Some(t));
        assert_eq!((g.stats.ready, g.bytes), (1, 0));
        assert!(g.pop(b).is_none());
    }
    #[test]
    fn budgets_are_hard_limits() {
        for (size, n) in [(65536, CAP), (1048576, 64)] {
            let mut g = Grace::default();
            let a = admit();
            for i in 0..n {
                assert!(g.push((0, 0, i as u32), size, a));
            }
            assert!(!g.push((0, 1, 0), size, a));
            assert_eq!(g.stats.full, 1);
            assert!(g.bytes <= MAX_BYTES);
            for i in 0..n {
                assert_eq!(g.pop(Sample { level: 1, ..a }), Some((0, 0, i as u32)));
            }
            assert_eq!((g.stats.flushed, g.bytes), (n as u64, 0));
        }
    }
    #[test]
    fn pressure_stale_and_no_overlap_bypass() {
        let mut g = Grace::default();
        let a = admit();
        let t = (0, 0, 0);
        for s in [
            Sample { slack: None, ..a },
            Sample {
                slack: Some(MIN_SLACK - 1),
                ..a
            },
            Sample { level: 4, ..a },
            Sample {
                finished: 8812,
                ..a
            },
        ] {
            assert!(!g.push(t, 65536, s));
        }
        let c = g.stats;
        assert_eq!(
            (c.bypass_pressure, c.bypass_stale, c.bypass_shallow, c.held),
            (2, 1, 1, 0)
        );
        assert!(g.push(t, 65536, a));
        assert_eq!(g.pop(Sample { slack: None, ..a }), Some(t));
        assert_eq!(g.stats.flushed, 1);
    }
    #[test]
    fn no_present_cannot_stall_reclamation() {
        let mut g = Grace::default();
        let a = admit();
        let t = (0, 0, 1);
        assert!(g.push(t, 65536, a));
        assert!(
            g.pop(Sample {
                at: a.at + MAX_US - 1,
                ..a
            })
            .is_none()
        );
        assert_eq!(
            g.pop(Sample {
                at: a.at + MAX_US,
                ..a
            }),
            Some(t)
        );
        assert_eq!(g.stats.timed, 1);
    }
    #[test]
    fn geometry_and_unexpected_sizes_do_not_even_sample() {
        let mut g = Grace::default();
        let mut p = Pass::new(&mut g, 1);
        p.active = true;
        assert!(!p.defer((0, 0, 0), Class::Geometry, 65536, || panic!("unexpected generation lookup")));
        assert!(!p.defer((0, 0, 1), Class::Positions, 131072, || panic!("unexpected generation lookup")));
        p.active = false;
        assert!(!p.defer((0, 0, 2), Class::Structures, 65536, || panic!("unexpected generation lookup")));
        assert!(p.sample.is_none());
    }
}

#[cfg(all(test, windows))]
thread_local! {
    static INJECT: std::cell::Cell<Option<Sample>>=const{std::cell::Cell::new(None)};
}

// The ordinary sparse hardware test owns the submission lock and marker waits.
// Clock, pressure and headroom are synthetic. Real graphics-queue tile mappings.
#[cfg(all(test, windows))]
pub(crate) fn exercise(host: &crate::host::Host) {
    use super::{
        D3D12_RESOURCE_STATE_COMMON, NEXT_IDLE_US, Ordering, Sparse, TILE, URGENT, idle_test,
        registry, send, send_for_pieces,
    };
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            INJECT.set(None);
            idle_test::NOW.set(None);
        }
    }
    let _reset = Reset;
    let case = std::env::var("JJAM_MAPPED_CASE").unwrap();
    if case == "fragment" { fragment(host); return; }
    let buffer = Sparse::new(
        TILE * 3,
        TILE,
        D3D12_RESOURCE_STATE_COMMON,
        Class::Structures,
    )
    .unwrap();
    let pos = Sparse::new(
        1 << 20,
        1 << 20,
        D3D12_RESOURCE_STATE_COMMON,
        Class::Positions,
    )
    .unwrap();
    assert!(enabled());
    let a = buffer.span(0, TILE * 3).unwrap();
    let b = pos.span(0, 1 << 20).unwrap();
    send_for_pieces(host);
    drop((a, b));
    assert!(!URGENT.load(Ordering::Acquire));
    let deadline = NEXT_IDLE_US.load(Ordering::Acquire);
    assert_ne!(deadline, u64::MAX);
    let mut s = Sample {
        at: deadline + 1_000,
        started: 8813,
        finished: 8807,
        frame: 2061,
        level: 0,
        slack: Some(1 << 30),
    };
    INJECT.set(Some(s));
    idle_test::NOW.set(Some(deadline - 1));
    send(host);
    assert_eq!(registry().grace.stats.offered, 0);
    // Last token can be slightly newer than the first one.
    let last = registry().idle.back().unwrap().0 + super::IDLE_US;
    idle_test::NOW.set(Some(last));
    send_for_pieces(host);
    assert_eq!(NEXT_IDLE_US.load(Ordering::Acquire), u64::MAX);
    assert!(URGENT.load(Ordering::Acquire));
    {
        let r = registry();
        assert_eq!(
            (r.grace.queue.len(), r.grace.bytes),
            (4, 3 * TILE + (1 << 20))
        );
        assert_eq!(r.buffers[&pos.id].chunks.len(), 1);
        assert_eq!(r.buffers[&buffer.id].chunks.len(), 3);
    }
    s.frame += 1;
    s.finished = 8813;
    s.started = 8850;
    INJECT.set(Some(s));
    send(host);
    assert_eq!(registry().grace.queue.len(), 4);
    let reuse = if case == "reuse" {
        Some(buffer.span(TILE, TILE).unwrap())
    } else {
        None
    };
    let id = buffer.id;
    let owner = if case == "dead" {
        drop(buffer);
        send(host);
        assert!(!registry().buffers.contains_key(&id));
        None
    } else {
        Some(buffer)
    };
    match case.as_str() {
        "pressure" => s.level = 4,
        "stale" => s.slack = None,
        "timeout" => s.at += MAX_US,
        "ready" | "dead" | "reuse" => s.frame += 1,
        _ => panic!("invalid test"),
    }
    INJECT.set(Some(s));
    send_for_pieces(host);
    {
        let r = registry();
        assert!(!r.grace.pending() && r.grace.bytes == 0);
        assert!(r.buffers[&pos.id].chunks.is_empty());
        let c = r.grace.stats;
        let cancelled = match &*case {
            "dead" => 3,
            "reuse" => 1,
            _ => 0,
        };
        assert_eq!(
            (c.offered, c.held, c.unmapped, c.cancelled),
            (4, 4, 4 - cancelled, cancelled)
        );
        if case == "reuse" {
            let chunks = &r.buffers[&id].chunks;
            assert_eq!(chunks.len(), 1);
            let k = &chunks[&1];
            assert!(k.mapped && k.users == 1 && k.idle_at.is_none());
        }
        match case.as_str() {
            "timeout" => assert_eq!(c.timed, 4),
            "pressure" | "stale" => assert_eq!(c.flushed, 4),
            _ => assert_eq!(c.ready, 4),
        }
        println!("mapped54 case={case} mock_inputs=1 pending=0 bytes=0 {c:?}");
    }
    assert!(!URGENT.load(Ordering::Acquire));
    drop(reuse);
    drop(owner);
    drop(pos);
    send(host);
    assert!(registry().buffers.is_empty());
}

#[cfg(test)]
#[test]
fn generation_limit_survives_partial_release_and_slot_reuse() {
    let mut g = Grace::empty();
    let mut s = Sample {
        at: 10,
        started: 100,
        finished: 90,
        frame: 8,
        level: 0,
        slack: Some(MIN_SLACK),
    };
    for i in 1..=16 {
        assert!(g.admit((0, i, 0), 65536, s, i))
    }
    s.started = 104;
    assert!(g.admit((0, 1, 1), 65536, s, 1));
    assert!(!g.admit((0, 17, 0), 65536, s, 17));
    s.finished = 100;
    s.frame = 10;
    assert!(g.pop(s).is_some());
    assert!(!g.admit((0, 17, 0), 65536, s, 17));
    assert!(g.pop(s).is_some());
    assert!(g.admit((0, 17, 0), 65536, s, 17));
    assert_eq!(g.stats.max_groups, 16);
    assert_eq!(g.stats.group_full, 2);
    s.level = 1;
    while g.pop(s).is_some() {}
    assert!(g.owners.iter().all(|slot| slot.1 == 0));
    assert_eq!((g.bytes, g.stats.held), (0, 18));
}
#[cfg(all(test, windows))]
fn fragment(host: &crate::host::Host) {
    use super::{
        D3D12_RESOURCE_STATE_COMMON, IDLE_US, Sparse, TILE, idle_test, registry, send,
        send_for_pieces,
    };
    let count = 17 * 64;
    let b = Sparse::new(
        TILE * count,
        TILE,
        D3D12_RESOURCE_STATE_COMMON,
        Class::Structures,
    )
    .unwrap();
    assert!(enabled());
    let mut chunks: Vec<_> = (0..count)
        .map(|c| b.span(TILE * c, TILE).unwrap())
        .map(Some)
        .collect();
    send_for_pieces(host);
    let victims = {
        let r = registry();
        let mut all = std::collections::BTreeMap::new();
        for (&i, k) in &r.buffers[&b.id].chunks {
            all.entry(k.tiles.fixed_generation().unwrap()).or_insert(i);
        }
        assert_eq!(all.len(), 17);
        all
    };
    for i in victims.values() {
        drop(chunks[*i as usize].take().unwrap());
    }
    let at = registry().idle.back().unwrap().0 + IDLE_US;
    let mut s = Sample {
        at,
        started: 8813,
        finished: 8807,
        frame: 2061,
        level: 0,
        slack: Some(1 << 30),
    };
    INJECT.set(Some(s));
    idle_test::NOW.set(Some(at));
    send(host);
    {
        let r = registry();
        let g = &r.grace;
        assert_eq!(
            (
                g.queue.len(),
                g.bytes,
                g.stats.max_groups,
                g.stats.group_full
            ),
            (16, 16 * TILE, 16, 1)
        );
        assert!(g.owners.iter().all(|slot| slot.1 == 1));
        assert_eq!(r.buffers[&b.id].chunks.len(), count as usize - 1);
    }
    s.finished = 8813;
    s.frame = 2063;
    INJECT.set(Some(s));
    send_for_pieces(host);
    {
        let r = registry();
        let g = &r.grace;
        assert!(g.owners.iter().all(|slot| slot.1 == 0));
        assert_eq!(
            (g.stats.ready, g.stats.unmapped, g.bytes, g.queue.len()),
            (16, 16, 0, 0)
        );
        assert_eq!(r.buffers[&b.id].chunks.len(), count as usize - 17);
        assert!(
            r.buffers[&b.id]
                .chunks
                .values()
                .all(|k| k.mapped && k.users == 1)
        );
        println!(
            "bound55 case=fragment mock_inputs=1 heaps=17 chunks={count} pending=0 bytes=0 {:?}",
            g.stats
        );
    }
    drop(chunks);
    drop(b);
    send(host);
    assert!(registry().buffers.is_empty());
}
