//! CPU-only lifetime accounting for the exact-registration probe. No heap,
//! resource or window references. Nothing here authorizes resource sharing.
#[cfg(test)]
use super::{AliasPolicy, PAGE};
use super::{Member, exact};
use std::collections::{BTreeMap, HashMap};
use std::sync::{
    Arc, OnceLock,
    atomic::{AtomicBool, AtomicU64, Ordering::SeqCst},
};
use windows::Win32::Graphics::Direct3D12::{
    D3D12_HEAP_PROPERTIES, D3D12_HEAP_TYPE_DEFAULT, D3D12_RESOURCE_DESC as Desc,
};
type Range = (usize, usize);

fn gate(mode: exact::Mode, flag: Option<&str>) -> bool {
    mode == exact::Mode::Probe && flag == Some("1")
}
pub(super) fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| {
        gate(
            exact::mode(),
            std::env::var("JJAM_TEXTURE_LIVE").ok().as_deref(),
        )
    })
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash)]
struct Creation {
    initial: u32,
    clear: Option<[u32; 5]>,
}

#[derive(Default)]
struct Slot {
    opened: AtomicU64,
    closed: AtomicU64,
    flavor: OnceLock<Creation>,
}
impl Slot {
    fn read(&self) -> (u64, u64) {
        (self.opened.load(SeqCst), self.closed.load(SeqCst))
    }
}
#[derive(Clone)]
struct Entry {
    serial: u64,
    offset: u64,
    bytes: u64,
    meter: Arc<Slot>,
    proof: Arc<exact::Proof>,
}
struct Trial {
    range: Range,
    placement: u64,
    active: bool,
    backing: u64,
    entries: BTreeMap<usize, Entry>,
}
#[derive(Default)]
pub(super) struct Catalog {
    trials: Vec<Trial>,
}

#[derive(Clone)]
pub(crate) struct Candidate {
    meter: Arc<Slot>,
    desc: Desc,
    bytes: u64,
    flavor: Creation,
}
// A reference in the existing COM private data. Retains just a counter.
// SetPrivateDataInterface is allowed to refuse the tag: never count a failed
// attempt, and do not take the pool lock from a final-release callback.
pub(crate) struct Ticket {
    meter: Arc<Slot>,
    armed: AtomicBool,
}
impl Ticket {
    pub(crate) fn publish(&self) {
        if !self.armed.swap(true, SeqCst) {
            self.meter.opened.fetch_add(1, SeqCst);
        }
    }
}
impl Drop for Ticket {
    fn drop(&mut self) {
        if self.armed.load(SeqCst) {
            self.meter.closed.fetch_add(1, SeqCst);
        }
    }
}

static MISSED: AtomicU64 = AtomicU64::new(0);
static REFUSED: AtomicU64 = AtomicU64::new(0);
fn missed<T>() -> Option<T> {
    MISSED.fetch_add(1, SeqCst);
    None
}
pub(crate) fn refused() {
    REFUSED.fetch_add(1, SeqCst);
}
impl Candidate {
    pub(crate) fn ticket(
        self,
        heap: &D3D12_HEAP_PROPERTIES,
        actual: &Desc,
        bytes: u64,
    ) -> Option<Arc<Ticket>> {
        if heap.Type != D3D12_HEAP_TYPE_DEFAULT
            || !super::same(&self.desc, actual)
            || self.desc.Layout != actual.Layout
            || (self.desc.Alignment != 0 && self.desc.Alignment != actual.Alignment)
            || bytes != self.bytes
            || bytes == 0
            || bytes == u64::MAX
            || self.meter.flavor.get_or_init(|| self.flavor) != &self.flavor
        {
            return missed();
        }
        Some(Arc::new(Ticket {
            meter: self.meter,
            armed: AtomicBool::new(false),
        }))
    }
}

#[derive(Default, Debug, Eq, PartialEq, Clone)]
struct Totals {
    plans: u64,
    inactive: u64,
    backing: u64,
    objects: u64,
    registrations: u64,
    live: u64,
    // repeat counts only distinct simultaneously alive registrations, with
    // matching creation data. Never multiply savings by copies of a serial.
    repeat: u64,
    singleton: u64,
    compatible: u64,
    extra_objects: u64,
}
impl Totals {
    fn net(&self) -> i128 {
        i128::from(self.compatible) - i128::from(self.backing)
    }
}
impl Catalog {
    pub(super) fn add(&mut self, range: Range, placement: u64, plan: exact::Plan) {
        if !plan.worth_placing()
            || self
                .trials
                .iter()
                .any(|t| t.active && t.range == range && t.placement == placement)
        {
            return;
        }
        let mut entries = BTreeMap::new();
        for (address, (offset, serial, bytes, _)) in plan.items {
            let Some(proof) = plan.proofs.get(&address) else {
                return;
            };
            entries.insert(
                address,
                Entry {
                    serial,
                    offset,
                    bytes,
                    meter: Arc::default(),
                    proof: proof.clone(),
                },
            );
        }
        self.trials.push(Trial {
            range,
            placement,
            active: true,
            backing: plan.size,
            entries,
        });
    }
    pub(super) fn retain(&mut self, placement: u64, ranges: &[Range]) {
        self.trials.retain_mut(|t| {
            t.active &= t.placement == placement && ranges.contains(&t.range);
            // A pending or attached observation owns a counter. The plan
            // cost remains until all outstanding uses of the old cohort end.
            t.active || t.entries.values().any(|e| Arc::strong_count(&e.meter) > 1)
        });
    }

    fn lookup(
        &self,
        members: &BTreeMap<usize, Member>,
        seed: &Seed,
        read: impl FnMut(usize, usize) -> Option<Vec<(usize, [usize; 2])>>,
    ) -> Option<Candidate> {
        let t = self
            .trials
            .iter()
            .find(|t| t.active && t.range == seed.range && t.placement == seed.placement)?;
        let entry = t.entries.get(&seed.address)?;
        if entry.serial != seed.serial
            || !entry.proof.matches(
                members,
                seed.address,
                Some((seed.object, &seed.casts)),
                seed.placement,
                read,
            )
        {
            return missed();
        }
        Some(Candidate {
            meter: entry.meter.clone(),
            desc: seed.desc,
            bytes: entry.bytes,
            flavor: seed.flavor,
        })
    }
    fn snapshot(&self) -> Option<Totals> {
        self.collect(|| {})
    }
    fn collect(&self, between: impl FnOnce()) -> Option<Totals> {
        let mut sum = Totals::default();
        let mut reads = Vec::new();
        for trial in &self.trials {
            let mut groups = HashMap::<u64, HashMap<Creation, (u64, u64)>>::new();
            let mut alive = false;
            for e in trial.entries.values() {
                let (opened, closed) = e.meter.read();
                reads.push((&e.meter, (opened, closed)));
                let n = opened.checked_sub(closed)?;
                if n == 0 {
                    continue;
                }
                alive = true;
                sum.objects = sum.objects.checked_add(n)?;
                sum.registrations = sum.registrations.checked_add(1)?;
                sum.extra_objects = sum.extra_objects.checked_add(n - 1)?;
                sum.live = sum.live.checked_add(e.bytes.checked_mul(n)?)?;
                let (count, size) = groups
                    .entry(e.offset)
                    .or_default()
                    .entry(*e.meter.flavor.get()?)
                    .or_insert((0, e.bytes));
                if *size != e.bytes {
                    return None;
                }
                *count += 1;
            }
            if trial.active || alive {
                sum.plans += 1;
                if !trial.active {
                    sum.inactive += 1
                }
                sum.backing = sum.backing.checked_add(trial.backing)?;
            }
            for family in groups.values() {
                // At most one creation variant per planned offset can be
                // credited. Ignore additional backing copies of a registration.
                let (count, size) = *family.values().max_by_key(|(n, _)| *n)?;
                let bytes = count.checked_mul(size)?;
                sum.compatible = sum.compatible.checked_add(bytes)?;
                sum.repeat = sum.repeat.checked_add(bytes.checked_sub(size)?)?;
                if count == 1 {
                    sum.singleton = sum.singleton.checked_add(size)?;
                }
            }
        }
        between();
        // Counters only increase. Double collection rejects a concurrent
        // change even if a release cancels a creation between the reads.
        if reads.iter().any(|(meter, before)| meter.read() != *before) {
            return None;
        }
        Some(sum)
    }
}

pub(crate) struct Seed {
    range: Range,
    placement: u64,
    serial: u64,
    address: usize,
    object: usize,
    desc: Desc,
    casts: Box<[u32]>,
    flavor: Creation,
}
fn seed_from(
    m: &Member,
    range: Range,
    placement: u64,
    address: usize,
    object: usize,
    desc: &Desc,
    casts: &[u32],
    flavor: Creation,
) -> Option<Seed> {
    if object == 0
        || m.object != object
        || m.serial == 0
        || m.placement != placement
        || m.casts.as_ref() != casts
        || !super::same(&m.desc, desc)
        || m.desc.Alignment != desc.Alignment
        || m.desc.Layout != desc.Layout
        || address < range.0
        || m.end > range.1
        || address >= m.end
    {
        return missed();
    }
    Some(Seed {
        range,
        placement,
        serial: m.serial,
        address,
        object,
        desc: *desc,
        casts: m.casts.clone(),
        flavor,
    })
}
pub(crate) fn begin(
    address: usize,
    object: usize,
    desc: &Desc,
    casts: &[u32],
    initial: u32,
    clear: Option<[u32; 5]>,
) -> Option<Seed> {
    if address == 0 || !enabled() {
        return None;
    }
    let range = crate::regions::pool_range_of(address)?;
    let placement = crate::regions::pool_placements();
    let g = super::state();
    let m = g.as_ref()?.members.get(&address)?;
    seed_from(
        m,
        range,
        placement,
        address,
        object,
        desc,
        casts,
        Creation { initial, clear },
    )
}
pub(crate) fn finish(seed: Option<Seed>, casts: &[u32], flags: i32) -> Option<Candidate> {
    let seed = seed?;
    let current = || {
        crate::regions::pool_range_of(seed.address) == Some(seed.range)
            && crate::regions::pool_placements() == seed.placement
    };
    if flags != 0 || seed.casts.as_ref() != casts || !current() {
        return missed();
    }
    let g = super::state();
    let s = g.as_ref()?;
    let c = s
        .live
        .lookup(&s.members, &seed, crate::regions::pool_pages)?;
    if !current() {
        return missed();
    }
    Some(c)
}
pub(crate) fn report() {
    if !enabled() {
        return;
    }
    // Never block a resource creation when a summary is requested.
    let Ok(lock) = super::STATE.try_lock() else {
        tracing::info!("JJAM texture-lifetime unavailable, busy");
        return;
    };
    let Some(s) = lock.as_ref() else { return };
    let Some(x) = s.live.snapshot() else {
        drop(lock);
        tracing::info!("JJAM texture-lifetime unavailable, changes during sample");
        return;
    };
    drop(lock);
    tracing::info!("{}", x.line());
}
impl Totals {
    fn line(&self) -> String {
        format!(
            "JJAM texture-lifetime v1 plans={} inactive={} backing={} objects={} registrations={} live={} repeat={} singleton={} compatible={} extras={} net={} excluded={} tagfail={}",
            self.plans,
            self.inactive,
            self.backing,
            self.objects,
            self.registrations,
            self.live,
            self.repeat,
            self.singleton,
            self.compatible,
            self.extra_objects,
            self.net(),
            MISSED.load(SeqCst),
            REFUSED.load(SeqCst)
        )
    }
}

#[cfg(test)]
fn sample_pair(desc: Desc, bytes: u64, align: u64) -> (Catalog, [Candidate; 2]) {
    Fixture::new(desc, bytes, align).pair()
}

#[cfg(test)]
struct Fixture {
    members: BTreeMap<usize, Member>,
    pages: Vec<(usize, [usize; 2])>,
    range: Range,
    addresses: [usize; 2],
    bytes: u64,
    align: u64,
}
#[cfg(test)]
impl Fixture {
    fn new(desc: Desc, bytes: u64, align: u64) -> Self {
        let n = (bytes as usize).div_ceil(PAGE);
        let addresses = [PAGE, (n + 2) * PAGE];
        let mut members = BTreeMap::new();
        let mut pages = vec![];
        for (i, at) in addresses.into_iter().enumerate() {
            members.insert(
                at,
                Member {
                    serial: i as u64 + 1,
                    object: i + 10,
                    placement: 5,
                    end: at + bytes as usize,
                    desc,
                    casts: Box::default(),
                },
            );
            for j in 0..n {
                pages.push((at + j * PAGE, [17, j]));
            }
        }
        Self {
            members,
            pages,
            range: (0, (2 * n + 4) * PAGE),
            addresses,
            bytes,
            align,
        }
    }
    fn plan(&self) -> exact::Plan {
        exact::plan(
            &self.members,
            self.range,
            5,
            &self.pages,
            &AliasPolicy::new(None, None, None),
            |_| Some((self.bytes, self.align)),
        )
        .unwrap()
    }
    fn seed(&self, i: usize) -> Seed {
        let a = self.addresses[i];
        let m = &self.members[&a];
        seed_from(
            m,
            self.range,
            5,
            a,
            m.object,
            &m.desc,
            &m.casts,
            Creation {
                initial: windows::Win32::Graphics::Direct3D12::D3D12_RESOURCE_STATE_RENDER_TARGET.0
                    as u32,
                clear: None,
            },
        )
        .unwrap()
    }
    fn resolve(&self, c: &Catalog, s: &Seed) -> Option<Candidate> {
        c.lookup(&self.members, s, |start, end| {
            Some(
                self.pages
                    .iter()
                    .copied()
                    .filter(|(at, _)| *at >= start && *at < end)
                    .collect(),
            )
        })
    }
    fn pair(&self) -> (Catalog, [Candidate; 2]) {
        let mut c = Catalog::default();
        c.add(self.range, 5, self.plan());
        let entries = [0, 1].map(|i| self.resolve(&c, &self.seed(i)).expect("exact pair"));
        (c, entries)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Graphics::Direct3D12::*;
    use windows::Win32::Graphics::Dxgi::Common::*;
    const B: u64 = 2 * PAGE as u64;
    fn desc() -> Desc {
        Desc {
            Dimension: D3D12_RESOURCE_DIMENSION_TEXTURE2D,
            Width: 256,
            Height: 128,
            DepthOrArraySize: 1,
            MipLevels: 1,
            Format: DXGI_FORMAT_R8G8B8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Flags: D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET,
            ..Default::default()
        }
    }
    fn card() -> D3D12_HEAP_PROPERTIES {
        D3D12_HEAP_PROPERTIES {
            Type: D3D12_HEAP_TYPE_DEFAULT,
            ..Default::default()
        }
    }
    fn fresh() -> Fixture {
        Fixture::new(desc(), B, PAGE as u64)
    }
    fn ticket(c: &Candidate) -> Arc<Ticket> {
        c.clone().ticket(&card(), &desc(), B).unwrap()
    }
    fn live(c: &Candidate) -> Arc<Ticket> {
        let t = ticket(c);
        t.publish();
        t
    }

    #[test]
    fn explicit_probe_only() {
        for mode in [
            exact::Mode::Off,
            exact::Mode::Probe,
            exact::Mode::Placed,
            exact::Mode::Invalid,
        ] {
            for flag in [None, Some("1"), Some(" 1"), Some("0"), Some("")] {
                assert_eq!(
                    gate(mode, flag),
                    mode == exact::Mode::Probe && flag == Some("1")
                );
            }
        }
    }
    #[test]
    fn reject_changed_placement_serial_order_and_busy_pages() {
        let mut f = fresh();
        let (c, _) = f.pair();
        let seed = f.seed(0);
        assert!(c.lookup(&f.members, &seed, |_, _| None).is_none());
        f.pages.swap(2, 3);
        assert!(f.resolve(&c, &seed).is_none());
        f.pages.swap(2, 3);
        f.pages[3].1 = [18, 1];
        assert!(f.resolve(&c, &seed).is_none());
        f.pages[3].1 = [17, 1];
        f.members.get_mut(&f.addresses[1]).unwrap().placement = 6;
        assert!(f.resolve(&c, &seed).is_none());
        f.members.get_mut(&f.addresses[1]).unwrap().placement = 5;
        assert!(f.resolve(&c, &seed).is_some());
        f.members.get_mut(&f.addresses[0]).unwrap().serial += 10;
        assert!(f.resolve(&c, &seed).is_none());
        assert!(f.resolve(&c, &f.seed(0)).is_none());
    }
    #[test]
    fn refuse_unverified_initial_and_final_properties() {
        let f = fresh();
        let (c, opts) = f.pair();
        let s = f.seed(0);
        let m = &f.members[&s.address];
        let before = |d: &Desc, casts: &[u32]| {
            seed_from(
                m,
                s.range,
                s.placement,
                s.address,
                m.object,
                d,
                casts,
                s.flavor,
            )
        };
        assert!(before(&desc(), &[99]).is_none());
        assert!(
            before(
                &Desc {
                    Alignment: B,
                    ..desc()
                },
                &[]
            )
            .is_none()
        );
        assert!(
            before(
                &Desc {
                    Layout: D3D12_TEXTURE_LAYOUT_ROW_MAJOR,
                    ..desc()
                },
                &[]
            )
            .is_none()
        );
        assert!(
            before(
                &Desc {
                    MipLevels: 2,
                    ..desc()
                },
                &[]
            )
            .is_none()
        );
        let mut different = f.seed(0);
        different.object = 34;
        assert!(f.resolve(&c, &different).is_none());
        let k = &opts[0];
        assert!(k.clone().ticket(&card(), &desc(), B + 1).is_none());
        assert!(
            k.clone()
                .ticket(&card(), &Desc { Width: 1, ..desc() }, B)
                .is_none()
        );
        assert!(
            k.clone()
                .ticket(
                    &D3D12_HEAP_PROPERTIES {
                        Type: D3D12_HEAP_TYPE_UPLOAD,
                        ..card()
                    },
                    &desc(),
                    B
                )
                .is_none()
        );
        let unused = ticket(k);
        drop(unused);
        assert_eq!(c.snapshot().unwrap().live, 0);
    }
    #[test]
    fn incompatible_clear_or_state_does_not_gain_bytes() {
        for which in 0..2 {
            let (c, [a, mut b]) = fresh().pair();
            if which == 0 {
                b.flavor.clear = Some([28, 0, 0, 0, 0]);
            } else {
                b.flavor.initial += 1;
            }
            let (_a, _b) = (live(&a), live(&b));
            let x = c.snapshot().unwrap();
            assert_eq!((x.repeat, x.live, x.compatible, x.net()), (0, 2 * B, B, 0));
            b.flavor.initial += 1;
            assert!(b.ticket(&card(), &desc(), B).is_none());
        }
    }
    #[test]
    fn partial_overlap_and_high_risk_format_are_rejected() {
        let mut f = fresh();
        f.pages[3].1 = [17, 3];
        assert!(!f.plan().worth_placing());
        let risky = Fixture::new(
            Desc {
                Format: DXGI_FORMAT_R11G11B10_FLOAT,
                ..desc()
            },
            B,
            PAGE as u64,
        );
        assert!(!risky.plan().worth_placing());
    }
    #[test]
    fn idle_active_backing_can_cost_more_than_live_bytes() {
        let (c, [a, b]) = fresh().pair();
        assert_eq!(c.snapshot().unwrap().net(), -i128::from(B));
        let x = live(&a);
        let y = live(&a); // another physical object, same registration
        let z = y.clone();
        y.publish();
        drop(y);
        let s = c.snapshot().unwrap();
        assert_eq!(
            (s.extra_objects, s.objects, s.live, s.repeat, s.net()),
            (1, 2, 2 * B, 0, 0)
        );
        let w = live(&b);
        let s = c.snapshot().unwrap();
        assert_eq!(
            (s.objects, s.registrations, s.repeat, s.net()),
            (3, 2, B, i128::from(B))
        );
        drop((x, z, w));
        assert_eq!(c.snapshot().unwrap().live, 0);
    }
    #[test]
    fn no_credit_between_generation_twins_and_no_leak_after_drop() {
        let mut f = fresh();
        let (mut c, [a, b]) = f.pair();
        let old = live(&a);
        drop((a, b));
        c.retain(6, &[f.range]);
        for m in f.members.values_mut() {
            m.placement = 6;
            m.serial += 10
        }
        let p = exact::plan(
            &f.members,
            f.range,
            6,
            &f.pages,
            &AliasPolicy::new(None, None, None),
            |_| Some((B, PAGE as u64)),
        )
        .unwrap();
        c.add(f.range, 6, p);
        let e = &c.trials[1].entries[&f.addresses[1]];
        let other = live(&Candidate {
            meter: e.meter.clone(),
            desc: desc(),
            bytes: B,
            flavor: Creation {
                initial: 0,
                clear: None,
            },
        });
        let s = c.snapshot().unwrap();
        assert_eq!(
            (s.plans, s.inactive, s.live, s.repeat, s.backing, s.net()),
            (2, 1, 2 * B, 0, 2 * B, 0)
        );
        drop(old);
        c.retain(6, &[f.range]);
        assert_eq!(c.trials.len(), 1);
        drop(other);
        c.retain(6, &[]);
        assert!(c.trials.is_empty());
    }
    #[test]
    fn reject_racing_counts_even_if_live_count_appears_unchanged() {
        let (c, [a, _]) = fresh().pair();
        assert!(c.collect(|| drop(live(&a))).is_none());
        assert_eq!(c.snapshot().unwrap().live, 0);
    }
    #[test]
    fn simultaneous_last_reference_and_balanced_churn() {
        let (c, [a, b]) = fresh().pair();
        for count in [1, 2, 4, 8] {
            let barrier = Arc::new(std::sync::Barrier::new(count * 2 + 1));
            std::thread::scope(|scope| {
                for k in [&a, &b] {
                    for _ in 0..count {
                        let ready = barrier.clone();
                        scope.spawn(move || {
                            let t = live(k);
                            let other = t.clone();
                            drop(t);
                            ready.wait();
                            ready.wait();
                            drop(other);
                            for _ in 0..1024 {
                                drop(live(k))
                            }
                        });
                    }
                }
                barrier.wait();
                let s = c.snapshot();
                barrier.wait();
                let s = s.unwrap();
                assert_eq!(
                    (s.repeat, s.live, s.compatible),
                    (B, 2 * count as u64 * B, 2 * B)
                );
            });
            assert_eq!(c.snapshot().unwrap().live, 0);
        }
        println!("workers=2,4,8,16 extra_cycles=30720");
    }

    #[test]
    fn invalid_group_keys_or_unproven_peers_cannot_allocate() {
        use crate::poolheap::demand::Groups;
        let f = fresh();
        let mut p = f.plan();
        assert!(Groups::new(&p).is_some());
        p.items.get_mut(&f.addresses[1]).unwrap().0 = 1;
        assert!(Groups::new(&p).is_none());
        let mut p = f.plan();
        p.items.get_mut(&f.addresses[1]).unwrap().1 = 1;
        assert!(Groups::new(&p).is_none());
        let mut p = f.plan();
        p.proofs.remove(&f.addresses[0]);
        assert!(Groups::new(&p).is_none());
        let mut p = f.plan();
        p.proofs
            .insert(f.addresses[0], f.plan().proofs[&f.addresses[0]].clone());
        assert!(Groups::new(&p).is_none());
        let mut p = f.plan();
        p.items.get_mut(&f.addresses[1]).unwrap().2 += PAGE as u64;
        assert!(Groups::new(&p).is_none());
    }
}

#[cfg(all(test, windows))]
mod device;
