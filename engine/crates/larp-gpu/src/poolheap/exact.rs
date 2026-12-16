//! Optional strict matching of *complete* placed render targets. Reject partial
//! overlap, aliases across different formats and every stale reservation. In
//! probe mode no shared heap is created. Only the totals leave the process.
use super::*;
use windows::Win32::Graphics::Direct3D12::{
    D3D12_RESOURCE_DIMENSION_TEXTURE2D, D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS,
};
use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_R11G11B10_FLOAT;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Mode {
    Off,
    Probe,
    Placed,
    Invalid,
}
fn parse_mode(value: Option<&std::ffi::OsStr>) -> Mode {
    match value {
        None => Mode::Off,
        Some(raw) => match raw.to_str() {
            Some("probe") => Mode::Probe,
            Some("placed") => Mode::Placed,
            _ => Mode::Invalid,
        },
    }
}
pub(super) fn mode() -> Mode {
    static CHOICE: std::sync::OnceLock<Mode> = std::sync::OnceLock::new();
    *CHOICE.get_or_init(|| {
        let choice = parse_mode(std::env::var_os("JJAM_ALIAS_EXACT").as_deref());
        if choice == Mode::Invalid {
            tracing::warn!("Invalid JJAM_ALIAS_EXACT, leaving pool members separate");
        }
        choice
    })
}
#[derive(Hash, PartialEq, Eq)]
struct Shape {
    width: u64,
    height: u32,
    slices: u16,
    mips: u16,
    format: i32,
    flags: i32,
    alignment: u64,
    layout: i32,
    casts: Box<[u32]>,
    offset: usize,
    bytes: usize,
    pages: Vec<[usize; 2]>,
}

type Pages = [(usize, [usize; 2])];
fn shape(address: usize, m: &Member, pages: &Pages, policy: &AliasPolicy) -> Option<Shape> {
    let d = &m.desc;
    let writes =
        D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET | D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
    if d.Dimension != D3D12_RESOURCE_DIMENSION_TEXTURE2D
        || d.SampleDesc.Count != 1
        || d.SampleDesc.Quality != 0
        || d.Width == 0
        || d.Height == 0
        || d.MipLevels == 0
        || d.DepthOrArraySize == 0
        || (d.Flags & writes).0 == 0
        || (d.Flags & D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL).0 != 0
        || d.Format.0 <= 0
        || d.Format == DXGI_FORMAT_R11G11B10_FLOAT
        || policy.own.contains(&d.Format.0)
        || m.casts
            .iter()
            .any(|&f| f == DXGI_FORMAT_R11G11B10_FLOAT.0 as u32 || policy.own.contains(&(f as i32)))
    {
        return None;
    }
    let offset = address % PAGE;
    let bytes = m.end.checked_sub(address)?;
    if bytes == 0 {
        return None;
    }
    let count = offset.checked_add(bytes)?.div_ceil(PAGE);
    let first = address - offset;
    let i = pages.partition_point(|p| p.0 < first);
    let part = pages.get(i..i.checked_add(count)?)?;
    let mut ids = Vec::with_capacity(count);
    let mut distinct = HashSet::with_capacity(count);
    for (idx, &(at, id)) in part.iter().enumerate() {
        if first.checked_add(idx.checked_mul(PAGE)?)? != at || !distinct.insert(id) {
            return None;
        }
        ids.push(id);
    }
    Some(Shape {
        width: d.Width,
        height: d.Height,
        slices: d.DepthOrArraySize,
        mips: d.MipLevels,
        format: d.Format.0,
        flags: d.Flags.0,
        alignment: d.Alignment,
        layout: d.Layout.0,
        casts: m.casts.clone(),
        offset,
        bytes,
        pages: ids,
    })
}

/// Retain one proof per group. Never log page identities or object pointers.
#[derive(Debug)]
pub(super) struct Proof {
    registrations: Vec<(usize, u64)>,
    pages: Vec<[usize; 2]>,
}
impl Proof {
    pub(super) fn matches(
        &self,
        members: &BTreeMap<usize, Member>,
        address: usize,
        requester: Option<(usize, &[u32])>,
        placement: u64,
        mut read: impl FnMut(usize, usize) -> Option<Vec<(usize, [usize; 2])>>,
    ) -> bool {
        let Some((object, casts)) = requester else {
            return false;
        };
        let Some(member) = members.get(&address) else {
            return false;
        };
        if object == 0
            || member.object != object
            || member.casts.as_ref() != casts
            || !self.registrations.contains(&(address, member.serial))
        {
            return false;
        }
        // Check every peer, including those already placed. Busy page table,
        // changed mapping or a replacement at the same address means no alias.
        self.registrations.iter().all(|&(at, serial)| {
            let Some(m) = members.get(&at) else {
                return false;
            };
            if m.placement != placement || m.serial != serial {
                return false;
            }
            let from = at - at % PAGE;
            let Some(mapped) = read(from, m.end) else {
                return false;
            };
            mapped.len() == self.pages.len()
                && mapped
                    .iter()
                    .zip(&self.pages)
                    .enumerate()
                    .all(|(i, (&(page, id), expected))| page == from + i * PAGE && id == *expected)
        })
    }
}

#[derive(Default, Debug)]
pub(super) struct Plan {
    pub(super) items: BTreeMap<usize, (u64, u64, u64, u64)>, // offset, registration serial, allocation size and alignment
    pub(super) proofs: BTreeMap<usize, Arc<Proof>>,
    pub(super) groups: usize,
    pub(super) own: u64,
    pub(super) size: u64,
    pub(super) alignment: u64,
    pub(super) considered: usize,
}
impl Plan {
    pub(super) fn worth_placing(&self) -> bool {
        self.groups > 0 && self.size > 0 && self.size < self.own
    }
}
pub(super) fn plan(
    members: &BTreeMap<usize, Member>,
    range: (usize, usize),
    placement: u64,
    pages: &Pages,
    policy: &AliasPolicy,
    mut query: impl FnMut(&Member) -> Option<(u64, u64)>,
) -> Option<Plan> {
    if range.0 >= range.1 || pages.windows(2).any(|w| w[0].0 >= w[1].0) {
        return None;
    }
    let mut groups: HashMap<Shape, Vec<usize>> = HashMap::new();
    let mut plan = Plan {
        alignment: PAGE as u64,
        ..Default::default()
    };
    for (&a, m) in members.range(range.0..range.1) {
        if m.placement != placement || m.end > range.1 {
            continue;
        }
        if let Some(k) = shape(a, m, pages, policy) {
            groups.entry(k).or_default().push(a);
            plan.considered += 1;
        }
    }
    let mut active = vec![];
    for (shape, group) in groups.into_iter().filter(|(_, g)| g.len() > 1) {
        // All members have identical D3D description and casts.
        let Some((size, align)) = query(&members[&group[0]]) else {
            continue;
        };
        if size == 0 || size == u64::MAX || align == 0 || !align.is_power_of_two() {
            continue;
        }
        active.push((size, align.max(PAGE as u64), group, shape.pages));
    }
    // Never let hash iteration order change offsets or the heap high-water mark.
    active.sort_by_key(|(_, align, g, _)| (std::cmp::Reverse(*align), g[0]));
    for (size, align, group, pages) in active {
        let at = plan.size.checked_next_multiple_of(align)?;
        plan.size = at.checked_add(size)?;
        plan.own = plan
            .own
            .checked_add(size.checked_mul(group.len() as u64)?)?;
        plan.alignment = plan.alignment.max(align);
        plan.groups += 1;
        let proof = Arc::new(Proof {
            registrations: group.iter().map(|&a| (a, members[&a].serial)).collect(),
            pages,
        });
        for a in group {
            plan.items.insert(a, (at, members[&a].serial, size, align));
            plan.proofs.insert(a, proof.clone());
        }
    }
    plan.size = plan.size.checked_next_multiple_of(plan.alignment)?;
    Some(plan)
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Graphics::Dxgi::Common::{
        DXGI_FORMAT_R8G8B8A8_UNORM, DXGI_FORMAT_R16G16B16A16_FLOAT, DXGI_SAMPLE_DESC,
    };
    fn tex(a: usize) -> Member {
        Member {
            object: a,
            serial: a as u64,
            placement: 1,
            end: a + 2 * PAGE,
            casts: Box::default(),
            desc: D3D12_RESOURCE_DESC {
                Dimension: D3D12_RESOURCE_DIMENSION_TEXTURE2D,
                Width: 256,
                Height: 128,
                DepthOrArraySize: 1,
                MipLevels: 1,
                Format: DXGI_FORMAT_R8G8B8A8_UNORM,
                Flags: D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET,
                SampleDesc: DXGI_SAMPLE_DESC {
                    Count: 1,
                    Quality: 0,
                },
                ..Default::default()
            },
        }
    }
    fn example() -> (BTreeMap<usize, Member>, Vec<(usize, [usize; 2])>) {
        let a = PAGE;
        let b = 4 * PAGE;
        (
            BTreeMap::from([(a, tex(a)), (b, tex(b))]),
            vec![
                (a, [1, 0]),
                (a + PAGE, [1, 1]),
                (b, [1, 0]),
                (b + PAGE, [1, 1]),
            ],
        )
    }
    fn run(m: &BTreeMap<usize, Member>, p: &Pages) -> Plan {
        plan(
            m,
            (0, 16 * PAGE),
            1,
            p,
            &AliasPolicy::new(None, None, None),
            |_| Some((2 * PAGE as u64, PAGE as u64)),
        )
        .unwrap()
    }
    #[test]
    fn explicit_invalid_mode_cannot_select_the_legacy_layout() {
        assert_eq!(parse_mode(None), Mode::Off);
        assert_eq!(parse_mode(Some("placed".as_ref())), Mode::Placed);
        assert_eq!(parse_mode(Some("probe".as_ref())), Mode::Probe);
        for invalid in ["", "off", "Placed", "probe ", "1"] {
            assert_eq!(parse_mode(Some(invalid.as_ref())), Mode::Invalid);
        }
    }
    #[test]
    fn old_object_changed_casts_and_superseded_peer_cannot_claim_same_shape() {
        let (mut m, p) = example();
        let t = run(&m, &p);
        let proof = &t.proofs[&PAGE];
        let read = |from, to| {
            Some(
                p.iter()
                    .copied()
                    .filter(|(a, _)| *a >= from && *a < to)
                    .collect(),
            )
        };
        let valid = Some((PAGE, &[] as &[u32]));
        assert!(proof.matches(&m, PAGE, valid, 1, read));
        assert!(!proof.matches(&m, PAGE, None, 1, read));
        assert!(!proof.matches(&m, PAGE, Some((PAGE + 1, &[])), 1, read));
        assert!(!proof.matches(&m, PAGE, Some((PAGE, &[28])), 1, read));
        assert!(!proof.matches(&m, PAGE, valid, 2, read));
        m.get_mut(&(4 * PAGE)).unwrap().serial += 1;
        assert!(!proof.matches(&m, PAGE, valid, 1, read));
        m.remove(&(4 * PAGE));
        assert!(!proof.matches(&m, PAGE, valid, 1, read));
    }
    #[test]
    fn stale_peer_mapping_or_busy_reader_prevents_reuse() {
        let (m, mut p) = example();
        let t = run(&m, &p);
        let proof = &t.proofs[&PAGE];
        let valid = Some((PAGE, &[] as &[u32]));
        assert!(!proof.matches(&m, PAGE, valid, 1, |_, _| None));
        p[2].1[0] += 1;
        assert!(!proof.matches(&m, PAGE, valid, 1, |from, to| {
            Some(
                p.iter()
                    .copied()
                    .filter(|(a, _)| *a >= from && *a < to)
                    .collect(),
            )
        }));
    }
    #[test]
    fn full_byte_identity_and_registration_serial() {
        let (m, p) = example();
        let t = run(&m, &p);
        assert!(t.worth_placing());
        assert_eq!(t.groups, 1);
        assert_eq!(t.own, 4 * PAGE as u64);
        assert_eq!(t.size, 2 * PAGE as u64);
        assert_eq!(t.items[&PAGE].0, t.items[&(4 * PAGE)].0);
        assert_ne!(t.items[&PAGE].1, t.items[&(4 * PAGE)].1);
    }
    #[test]
    fn partial_reordered_missing_or_repeated_physical_pages_are_never_shared() {
        for ids in [[0, 3], [1, 0], [0, 0]] {
            let (m, mut p) = example();
            p[2].1[1] = ids[0];
            p[3].1[1] = ids[1];
            assert!(run(&m, &p).items.is_empty());
        }
        let (m, p) = example();
        assert!(run(&m, &p[..3]).items.is_empty());
        let mut q = p.clone();
        q[3].0 += PAGE;
        assert!(run(&m, &q).items.is_empty());
        let mut q = p.clone();
        q[1].1 = q[0].1;
        q[3].1 = q[2].1;
        assert!(run(&m, &q).items.is_empty());
        let mut q = p;
        q.swap(0, 1);
        assert!(
            plan(
                &m,
                (0, 16 * PAGE),
                1,
                &q,
                &AliasPolicy::new(None, None, None),
                |_| unreachable!()
            )
            .is_none()
        );
    }
    #[test]
    fn independent_of_conflicting_format_override() {
        for i in 0..11 {
            let (mut m, p) = example();
            let first = m.get_mut(&PAGE).unwrap();
            match i {
                0 => first.placement += 1,
                1 => first.end -= 1,
                2 => first.desc.Width += 1,
                3 => first.desc.Height += 1,
                4 => first.desc.Format = DXGI_FORMAT_R16G16B16A16_FLOAT,
                5 => first.casts = vec![42].into_boxed_slice(),
                6 => first.desc.Alignment = PAGE as u64,
                7 => first.desc.MipLevels += 1,
                8 => first.desc.SampleDesc.Count = 2,
                9 => first.desc.Flags = D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL,
                _ => first.desc = buffer_desc(PAGE as u64),
            }
            assert!(run(&m, &p).items.is_empty());
        }
        let (mut m, p) = example();
        for t in m.values_mut() {
            t.desc.Format = DXGI_FORMAT_R11G11B10_FLOAT
        }
        let policy = AliasPolicy::new(Some(""), None, None);
        assert!(
            plan(&m, (0, 16 * PAGE), 1, &p, &policy, |_| unreachable!())
                .unwrap()
                .items
                .is_empty()
        );
    }
    #[test]
    fn selected_groups_are_aligned_disjoint_and_deterministic() {
        let (mut m, mut p) = example();
        for a in [8 * PAGE, 12 * PAGE] {
            let mut t = tex(a);
            t.desc.Width = 512;
            m.insert(a, t);
            p.extend([(a, [2, 0]), (a + PAGE, [2, 1])]);
        }
        for _ in 0..25 {
            let t = plan(
                &m,
                (0, 16 * PAGE),
                1,
                &p,
                &AliasPolicy::new(None, None, None),
                |m| {
                    let pages = if m.desc.Width == 256 { 2 } else { 4 };
                    Some((pages * PAGE as u64, pages * PAGE as u64))
                },
            )
            .unwrap();
            assert_eq!(t.groups, 2);
            assert_eq!(t.items[&(8 * PAGE)].0, 0);
            assert_eq!(t.items[&PAGE].0, 4 * PAGE as u64);
            assert_eq!(t.size, 8 * PAGE as u64);
        }
        let policy = AliasPolicy::new(None, None, None);
        assert!(
            plan(&m, (0, 16 * PAGE), 1, &p, &policy, |_| Some((
                u64::MAX - 1,
                65536
            )))
            .is_none()
        );
        assert!(
            !plan(&m, (0, 16 * PAGE), 1, &p, &policy, |_| None)
                .unwrap()
                .worth_placing()
        );
    }
}
