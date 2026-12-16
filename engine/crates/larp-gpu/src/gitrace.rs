//! Opt-in CPU trace of two FinalGather bindings. No GPU commands or address logs.
//! "frame" is the number of frame waits ended while recording. A recorded
//! indirect call can execute zero groups. No submission/completion is inferred.
use std::sync::{Mutex, OnceLock};

pub(crate) fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("JJAM_GI_TRACE").as_deref() == Ok("1"))
}
const PROGRAMS: [(&str, u8); 2] = [("2dc364df5d3278b8", 11), ("940c2635dc1312f4", 16)];
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
enum Route {
    #[default]
    Missing,
    Fallback,
    Ambiguous,
    Own,
    Bundle,
}
impl Route {
    fn name(self) -> &'static str {
        match self {
            Self::Missing => "missing",
            Self::Fallback => "fallback",
            Self::Ambiguous => "ambiguous",
            Self::Own => "own",
            Self::Bundle => "bundle",
        }
    }
}
#[derive(Clone, Copy, Default, Debug)]
pub(crate) struct Binding {
    program: Option<usize>,
    route: Route,
    format: u32,
}
impl Binding {
    pub(crate) fn begin(hash: &str, replacement: bool) -> Self {
        let program = PROGRAMS.iter().position(|&(h, _)| h == hash);
        Self {
            program,
            route: if replacement {
                Route::Missing
            } else {
                Route::Fallback
            },
            format: 0,
        }
    }
    pub(crate) fn target(self) -> Option<u8> {
        if self.route == Route::Fallback {
            return None;
        }
        self.program.map(|i| PROGRAMS[i].1)
    }
    fn observe(&mut self, route: Route, shape: u8, format: Option<u32>) {
        if self.target().is_none() {
            return;
        }
        if self.route != Route::Missing || shape != 2 {
            self.route = Route::Ambiguous;
            self.format = 0;
        } else {
            self.route = route;
            self.format = format.unwrap_or(0);
        }
    }
    pub(crate) fn own(
        &mut self,
        declared: Option<&(u8, u8, u32, u8)>,
        actual: (u8, u32, u8),
        read: impl FnOnce() -> Option<u32>,
    ) {
        let Some(reg) = self.target() else { return };
        let Some(&(t, table, entry, shape)) = declared else {
            return;
        };
        if t != reg {
            return;
        }
        if actual != (table, entry, shape) {
            self.observe(Route::Ambiguous, 0, None);
            return;
        }
        self.observe(Route::Own, shape, read());
    }
    pub(crate) fn bundle(
        &mut self,
        range: Option<(u8, u8)>,
        count: u8,
        declared: &[(u8, u8, u32, u8)],
        actual: &[(u8, u8, u8, u32, u8)],
        first: u32,
        read: impl FnOnce(u32) -> Option<u32>,
    ) {
        let Some(reg) = self.target() else { return };
        let mut hits = declared.iter().filter(|x| x.0 == reg);
        let Some(&(_, table, entry, shape)) = hits.next() else {
            return;
        };
        let found = range.and_then(|(base, n)| {
            let at = reg.checked_sub(base)?;
            if hits.next().is_some() || count != n || at >= n {
                return None;
            }
            let mut slots = actual.iter().filter(|x| x.0 == at);
            let &(_, _, root, index, kind) = slots.next()?;
            if (root, index, kind) != (table, entry, shape) || slots.next().is_some() {
                return None;
            }
            first.checked_add(u32::from(at))
        });
        match found {
            Some(slot) => self.observe(Route::Bundle, shape, read(slot)),
            None => self.observe(Route::Ambiguous, 0, None),
        }
    }
    // Only called after encoding a logical dispatch on its command list.
    pub(crate) fn recorded(self, list: u64, groups: Option<[u32; 3]>, limit: u32, calls: u32) {
        let Some(i) = self.program else { return };
        if calls == 0 || limit == 0 || groups.is_some_and(|g| g.contains(&0) || limit != 1) {
            return;
        }
        let indirect = groups.is_none();
        let frame = crate::frame::current();
        let sample = SAMPLERS[i].lock().unwrap_or_else(|e| e.into_inner()).take((
            self.route,
            self.format,
            indirect,
        ));
        let Some(seq) = sample else { return };
        let (shader, reg) = PROGRAMS[i];
        let path = if indirect { "indirect" } else { "direct" };
        let dimensions =
            groups.map_or_else(|| "unknown".into(), |[x, y, z]| format!("{x}x{y}x{z}"));
        tracing::info!(
            "JJAM_GI shader={shader} frame={frame} list={list} seq={seq} bind={} reg={reg} format={} path={path} groups={dimensions} limit={limit} calls={calls}",
            self.route.name(),
            self.format
        );
    }
}

struct Sampler {
    last: Option<(Route, u32, bool)>,
    number: u64,
    emitted: u32,
}
static SAMPLERS: [Mutex<Sampler>; 2] = [const { Mutex::new(Sampler::new()) }; 2];
impl Sampler {
    const fn new() -> Self {
        Self {
            last: None,
            number: 0,
            emitted: 0,
        }
    }
    fn take(&mut self, key: (Route, u32, bool)) -> Option<u64> {
        if self.emitted >= 2048 {
            return None;
        }
        self.number = self.number.checked_add(1)?;
        let changed = self.last.replace(key) != Some(key);
        if changed || self.number <= 4 || self.number.is_multiple_of(120) {
            self.emitted += 1;
            Some(self.number)
        } else {
            None
        }
    }
}

#[cfg(test)]
mod gitrace_tests {
    use super::*;
    #[test]
    fn targets_and_fallback() {
        assert_eq!(Binding::begin("unrelated", true).target(), None);
        for &(hash, t) in &PROGRAMS {
            let mut a = Binding::begin(hash, false);
            a.own(Some(&(t, 1, 100, 2)), (1, 100, 2), || panic!("fallback"));
            assert_eq!(a.route, Route::Fallback);
            let mut a = Binding::begin(hash, true);
            a.own(Some(&(t - 1, 1, 100, 2)), (1, 100, 2), || {
                panic!("wrong register")
            });
            assert_eq!(a.route, Route::Missing);
            a.own(Some(&(t, 1, 100, 2)), (1, 100, 2), || Some(28));
            assert_eq!((a.route, a.format), (Route::Own, 28));
            a.own(Some(&(t, 1, 100, 2)), (1, 100, 2), || Some(28));
            assert_eq!((a.route, a.format), (Route::Ambiguous, 0));
        }
    }
    #[test]
    fn nonzero_bundle_base_and_rejected_maps() {
        for &(hash, t) in &PROGRAMS {
            let mut a = Binding::begin(hash, true);
            a.bundle(
                Some((t - 3, 4)),
                4,
                &[(t, 1, 100, 2)],
                &[(3, 255, 1, 100, 2)],
                800,
                |slot| {
                    assert_eq!(slot, 803);
                    Some(10)
                },
            );
            assert_eq!((a.route, a.format), (Route::Bundle, 10));
            for (base, count, first, entry) in [
                (t + 1, 4, 0, 100),
                (t - 3, 3, 0, 100),
                (t - 3, 4, u32::MAX, 100),
                (t - 3, 4, 0, 99),
            ] {
                let mut b = Binding::begin(hash, true);
                b.bundle(
                    Some((base, 4)),
                    count,
                    &[(t, 1, 100, 2)],
                    &[(3, 255, 1, entry, 2)],
                    first,
                    |_| panic!("invalid slot"),
                );
                assert_eq!((b.route, b.format), (Route::Ambiguous, 0));
            }
        }
    }
    #[test]
    fn sample_period_and_bounds() {
        let mut s = Sampler::new();
        for n in 1..=121 {
            assert_eq!(
                s.take((Route::Bundle, 24, true)),
                (n <= 4 || n == 120).then_some(n)
            );
        }
        assert_eq!(s.take((Route::Own, 24, true)), Some(122));
        assert_eq!(s.take((Route::Own, 24, false)), Some(123));
        assert_eq!(s.take((Route::Own, 0, false)), Some(124));
        for i in 0..4000 {
            s.take((Route::Own, i, true));
        }
        assert_eq!(s.emitted, 2048);
        assert_eq!(s.take((Route::Bundle, 10, true)), None);
    }
}
