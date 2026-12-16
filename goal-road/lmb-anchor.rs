// Selecting a binding and retaining owners are separate decisions.
// An unsubmitted list can still be reset. Never borrow its array just
// because its recording is newer than the list that will use the view.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum AnchorIssue { ForeignOnly, Incompatible, WrongKind }

impl<T> Versions<T> {
    fn explicit_owner(&self, list: u64, top: impl Fn(&T) -> bool,
                      address: impl Fn(&T) -> u64, compatible: impl Fn(&T, &T) -> bool)
        -> Result<&Arc<Generation<T>>, AnchorIssue>
    {
        let owner = self.for_list(list).ok_or(AnchorIssue::ForeignOnly)?;
        if !top(&owner.data) { return Err(AnchorIssue::WrongKind); }
        // A same-recording build is ordered before the read. Foreign
        // writers cannot be interleaved inside this command list.
        if self.pending.iter().any(|g| g.list == list) { return Ok(owner); }
        for other in &self.pending {
            if address(&other.data) != address(&owner.data) { continue; }
            // A cancelled in-place write must leave the same pair usable.
            // Check intermediate writers too, including A -> B -> A.
            if other.allocation != owner.allocation || !top(&other.data)
                || !compatible(&owner.data, &other.data) {
                return Err(AnchorIssue::Incompatible);
            }
        }
        Ok(owner)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum AnchorMode { Off, Observe, Guard }
fn anchor_mode() -> AnchorMode {
    static MODE: OnceLock<AnchorMode> = OnceLock::new();
    *MODE.get_or_init(|| match std::env::var("JJAM_RT_ANCHOR").as_deref() {
        Ok("observe") => AnchorMode::Observe,
        Ok("guard") => AnchorMode::Guard,
        _ => AnchorMode::Off,
    })
}
static ANCHOR_STATS: [AtomicU64; 6] = [const { AtomicU64::new(0) }; 6];

type Owners = smallvec::SmallVec<[Arc<Generation>; 4]>;
struct Explicit {
    held: Owners,
    binding: Option<(u64, u64)>,
    issue: Option<AnchorIssue>,
    changed: bool,
    writer: u64,
    build: u64,
}

fn checked_binding(title: u64, list: u64, pool: u64, mode: AnchorMode) -> Option<Explicit> {
    let guard = map_read();
    let s = guard.as_ref()?.get(&title)?;
    let latest = s.latest()?;
    // The baseline path has the same fallback for an absent top level.
    let choice = s.explicit_owner(list, |g| g.top, |g| g.gpu, |a,b| {
        a.resource == b.resource && a.range.as_ref().map(Arc::as_ptr) == b.range.as_ref().map(Arc::as_ptr)
    });
    if !latest.top && !s.readers().any(|g| g.top) { return None; }
    let changed = choice.is_ok_and(|g| g.build != latest.build);
    let selected = if mode == AnchorMode::Guard { choice.ok() } else { latest.top.then_some(latest) };
    let binding = selected.map(|g| (g.gpu, pool + g.range.as_ref().map_or(0, |r| r.at)));
    let held = owner_snapshot(s, title);
    Some(Explicit { held, binding, issue: choice.err(), changed, writer: latest.list, build: latest.build })
}

// No locks from the structure registry are held during logging or list retention.
fn anchor_record(result: &Explicit, mode: AnchorMode, list: u64, hash: &str) {
    ANCHOR_STATS[0].fetch_add(1, Ordering::Relaxed);
    let index = match result.issue {
        Some(AnchorIssue::ForeignOnly) => 2,
        Some(AnchorIssue::Incompatible) => 3,
        Some(AnchorIssue::WrongKind) => 4,
        None if result.changed => 1,
        _ => return,
    };
    if result.issue.is_some() && mode == AnchorMode::Guard {
        ANCHOR_STATS[5].fetch_add(1, Ordering::Relaxed);
    }
    if ANCHOR_STATS[index].fetch_add(1, Ordering::Relaxed) < 4 {
        tracing::info!(?mode, kind = index, list, hash, writer = result.writer, build = result.build,
                       "Jjamppong RT owner event v1");
    }
}
fn anchor_report() {
    let mode = anchor_mode();
    if mode == AnchorMode::Off { return; }
    let [reads, changed, foreign, conflict, wrong, rejected] =
        std::array::from_fn(|i| ANCHOR_STATS[i].load(Ordering::Relaxed));
    tracing::info!(?mode, reads, changed, foreign, conflict, wrong, rejected, "Jjamppong RT owner v1");
}

#[cfg(test)]
mod anchor_tests {
    use super::*;
    // VA, backing resource, instance array owner, top/bottom
    type View = (u64, u32, u32, bool);
    const A: View = (1024, 1, 7, true);
    fn pick(s: &Versions<View>, list: u64) -> Result<u64, AnchorIssue> {
        s.explicit_owner(list, |g| g.3, |g| g.0, |a,b| (a.1,a.2)==(b.1,b.2)).map(|g| g.build)
    }
    #[test]
    fn unsubmitted_is_not_published_and_same_list_is_ordered() {
        let mut v = Versions::<View>::new();
        let a = v.record_on(A,false,1);
        assert_eq!(pick(&v,2),Err(AnchorIssue::ForeignOnly));
        assert_eq!(pick(&v,1),Ok(a.build));
        let b = v.record_on((1024,1,9,true),false,1);
        v.record_on((1024,1,10,true),false,2);
        assert_eq!(pick(&v,1),Ok(b.build));
        assert_eq!(v.readers().count(),3);
    }
    #[test]
    fn owner_survives_foreign_reset_and_a_new_address() {
        let mut v = Versions::<View>::new();
        let a = v.record_on(A,false,1);
        v.submit(&a,false).unwrap();
        let b = v.record_on((2048,3,4,true),true,2);
        assert_eq!(pick(&v,3),Ok(a.build));
        assert_eq!(pick(&v,2),Ok(b.build));
        assert_eq!(v.readers().count(),2);
        v.take_pending(&b).unwrap();
        assert_eq!(pick(&v,3),Ok(a.build));
        let next = v.record_on(A,false,4);
        assert_eq!(pick(&v,2),Ok(a.build));
        v.submit(&next,false).unwrap();
        assert_eq!(pick(&v,2),Ok(next.build));
    }
    #[test]
    fn array_moves_epoch_mismatch_and_intermediate_writers_are_checked() {
        for (other,changed) in [((1024,1,8,true),false),((1024,2,7,true),false),
                                ((1024,1,7,false),false),(A,true)] {
            let mut v = Versions::<View>::new();
            let a = v.record_on(A,false,1);
            v.submit(&a,false).unwrap();
            let b = v.record_on(other,changed,2);
            let c = v.record_on(A,false,3);
            assert_eq!(pick(&v,4),Err(AnchorIssue::Incompatible));
            v.take_pending(&c).unwrap();
            assert_eq!(pick(&v,4),Err(AnchorIssue::Incompatible));
            v.take_pending(&b).unwrap();
            assert_eq!(pick(&v,4),Ok(a.build));
        }
    }
    #[test]
    fn level_is_checked_on_the_selected_generation() {
        let mut v = Versions::<View>::new();
        let b = v.record_on((1024,1,7,false),false,2);
        v.submit(&b,false).unwrap();
        let a = v.record_on(A,true,1);
        assert_eq!(pick(&v,1),Ok(a.build));
        assert_eq!(pick(&v,3),Err(AnchorIssue::WrongKind));
    }
}
