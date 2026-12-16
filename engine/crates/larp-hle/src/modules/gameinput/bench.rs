//! Opt-in, finite test steps in the emulated gamepad. Does not send Windows input.
//! One short action per newly captured frame, no generic key or command interpreter.
use super::{A, PadState};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::time::{Duration, Instant};

static INPUT: AtomicU64 = AtomicU64::new(0);
pub(super) fn manual_input() {
    INPUT.fetch_add(1, Relaxed);
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Action {
    Player,
    Wake,
    Nudge,
    PanLeft,
    PanRight,
    TiltUp,
    TiltDown,
    Walk,
    Back,
    StrafeLeft,
    StrafeRight,
    Drive12,
    Drive20,
    Drive32,
    Reverse12,
    Reverse20,
    Reverse32,
    SteerLeft,
    SteerRight,
}

impl Action {
    fn parse(name: &str) -> Option<Self> {
        Some(match name {
            "player" => Self::Player,
            "wake" => Self::Wake,
            "nudge" => Self::Nudge,
            "pan-left" => Self::PanLeft,
            "pan-right" => Self::PanRight,
            "tilt-up" => Self::TiltUp,
            "tilt-down" => Self::TiltDown,
            "walk" => Self::Walk,
            "back" => Self::Back,
            "strafe-left" => Self::StrafeLeft,
            "strafe-right" => Self::StrafeRight,
            "drive-12" => Self::Drive12,
            "drive-20" => Self::Drive20,
            "drive-32" => Self::Drive32,
            "reverse-12" => Self::Reverse12,
            "reverse-20" => Self::Reverse20,
            "reverse-32" => Self::Reverse32,
            "steer-left" => Self::SteerLeft,
            "steer-right" => Self::SteerRight,
            _ => return None,
        })
    }
    fn driver(self) -> bool {
        matches!(self,
            Self::Drive12 | Self::Drive20 | Self::Drive32
            | Self::Reverse12 | Self::Reverse20 | Self::Reverse32
            | Self::SteerLeft | Self::SteerRight)
    }
    fn frames(self) -> u64 {
        match self {
            Self::Player | Self::Wake => 4,
            Self::Nudge => 5,
            Self::PanLeft | Self::PanRight => 10,
            Self::TiltUp | Self::TiltDown => 5,
            Self::Walk | Self::Back | Self::StrafeLeft | Self::StrafeRight => 13,
            Self::Drive12 | Self::Reverse12 | Self::SteerLeft | Self::SteerRight => 12,
            Self::Drive20 | Self::Reverse20 => 20,
            Self::Drive32 | Self::Reverse32 => 32,
        }
    }
    fn sample(self) -> PadState {
        let mut p = PadState::default();
        match self {
            Self::Player => p.buttons = A,
            Self::Wake => p.right_x = 0.55,
            Self::Nudge => p.left_y = 0.55,
            Self::PanLeft => p.right_x = -0.55,
            Self::PanRight => p.right_x = 0.55,
            Self::TiltUp => p.right_y = 0.4,
            Self::TiltDown => p.right_y = -0.4,
            Self::Walk => p.left_y = 0.65,
            Self::Back => p.left_y = -0.65,
            Self::StrafeLeft => p.left_x = -0.65,
            Self::StrafeRight => p.left_x = 0.65,
            // Stock car layout (native_actions.rs DRIVING/CAR and mnk.rs PAD_SOURCES).
            // Low input amplitudes, not measured speeds. LT brakes before reversing.
            // A pulse never steers and accelerates together.
            Self::Drive12 | Self::Drive20 | Self::Drive32 => p.right_trigger = 0.30,
            Self::Reverse12 | Self::Reverse20 | Self::Reverse32 => p.left_trigger = 0.30,
            Self::SteerLeft => p.left_x = -0.32,
            Self::SteerRight => p.left_x = 0.32,
        }
        p
    }
}

#[derive(Clone, Copy)]
struct Step {
    // A newer, rejected file must never take ownership of this release.
    seq: u32,
    action: Action,
    start: u64,
    at: Instant,
}
impl Step {
    fn finished(&self, now: Instant, frame: u64) -> bool {
        frame < self.start
            || frame - self.start >= self.action.frames()
            || now.duration_since(self.at) >= Duration::from_millis(self.action.frames() * 50)
    }
}

// Per-poll diagnostics only. Each wrapper returns its original argument unchanged.
// The labels are fixed. Never record key codes, command contents, or file paths.
#[derive(Default)]
struct Refusal(core::cell::Cell<Option<&'static str>>);

impl Refusal {
    fn fails(&self, label: &'static str, failure: bool) -> bool {
        if failure && self.0.get().is_none() {
            self.0.set(Some(label));
        }
        failure
    }
    fn passes(&self, label: &'static str, success: bool) -> bool {
        !self.fails(label, !success)
    }
    fn need<T>(&self, label: &'static str, value: Option<T>) -> Option<T> {
        self.fails(label, value.is_none());
        value
    }
}

#[cfg(test)]
fn parse(text: &str, current: u64, previous: u64) -> Option<(u64, Action)> {
    parse_checked(text, current, previous, &Refusal::default())
}

fn parse_checked(text: &str, current: u64, previous: u64, why: &Refusal) -> Option<(u64, Action)> {
    let mut it = text.split_ascii_whitespace();
    let frame = why.need("id_invalid", why.need("id_missing", it.next())?.parse::<u64>().ok())?;
    let action = why.need("action_invalid", Action::parse(why.need("action_missing", it.next())?))?;
    (why.passes("extra_tokens", it.next().is_none())
        && why.passes("id_reused", frame > previous)
        && why.passes("frame_stale", why.need("frame_future", current.checked_sub(frame))? <= 30))
        .then_some((frame, action))
}

fn regular(path: &Path, min: u64, max: u64) -> bool {
    use std::os::windows::fs::MetadataExt;
    path.symlink_metadata().is_ok_and(|m| {
        m.is_file() && m.file_attributes() & 0x400 == 0 && (min..=max).contains(&m.len())
    })
}

fn valid_context(action: Action, scene: bool, menu: bool, on_foot: bool, used: bool) -> bool {
    if action == Action::Player {
        !scene && !used
    } else {
        scene && !menu && on_foot
    }
}

/// Only deterministic test actions can run independently of desktop focus.
/// The normal live pad and every physical device keep their existing routing.
fn test_action(a: Action) -> bool {
    matches!(a, Action::Wake | Action::Nudge | Action::Player | Action::PanLeft | Action::PanRight | Action::TiltUp | Action::TiltDown)
}

fn isolated(dir: &Path) -> bool {
    if std::env::var("JJAM_QA_LOCAL").as_deref() != Ok("1")
        || std::env::var("LARP_NO_MODS").as_deref() != Ok("1")
        || std::env::var_os("JJAM_QA_DRIVE").is_some() { return false; }
    let Some(root) = dir.ancestors().nth(3) else { return false };
    let Some(data) = std::env::var_os("LARP_DATA_DIR").map(PathBuf::from) else { return false };
    let Some(arm) = data.parent().and_then(Path::file_name).and_then(|s| s.to_str()) else { return false };
    root.ends_with("play-lmb") && dir.parent().and_then(Path::parent) == Some(root.join("logs").as_path())
        && arm.strip_prefix("pad-").and_then(|s| s.parse::<u8>().ok()).is_some_and(|n| (1..=99).contains(&n))
        && data == root.join("tests").join(arm).join("data")
        && dir.parent().and_then(Path::file_name).and_then(|s| s.to_str()).is_some_and(|s| s.ends_with(&format!("-4k30-lmb-{arm}")))
        && regular(&dir.join("bench/player.png"), 131265, 131265)
}

#[cfg(test)]
#[test]
fn pilot_camera_only() {
    for a in [Action::Player,Action::PanLeft,Action::PanRight,Action::TiltUp,Action::TiltDown] { assert!(test_action(a)); }
    for a in [Action::Walk,Action::Back,Action::StrafeLeft,Action::StrafeRight,Action::SteerLeft,Action::Drive12,Action::Reverse20] { assert!(!test_action(a)); }
}
pub(super) struct Rig {
    local_test: bool,
    advertised: Instant,
    phase: u8,
    parked_fixture: bool,
    dir: PathBuf,
    seq: u32,
    last_frame: u64,
    last_poll: Instant,
    idle: Instant,
    input: u64,
    active: Option<Step>,
    player_used: bool,
    drive_enabled: bool,
    stopped: bool,
}

impl Rig {
    pub(super) fn open() -> Option<Self> {
        if std::env::var("JJAM_QA_PAD").as_deref() != Ok("1")
            || std::env::var_os("LARP_INPUT_SCRIPT").is_some()
        {
            return None;
        }
        let dir = PathBuf::from(std::env::var_os("LARP_CAPTURE")?);
        use std::os::windows::fs::MetadataExt;
        if !dir.is_absolute() || !dir.ends_with("frames") {
            return None;
        }
        for part in dir.join("bench").ancestors() {
            let meta = part.symlink_metadata().ok()?;
            if !meta.is_dir() || meta.file_attributes() & 0x400 != 0 {
                return None;
            }
        }
        let now = Instant::now();
        let local_test = isolated(&dir);
        if local_test { tracing::info!("Jjamppong isolated pad v1"); }
        tracing::info!("Jjamppong QA pad ready");
        Some(Self {
            local_test,
            advertised: now,
            phase: 0,
            parked_fixture: local_test && std::env::var("JJAM_QA_PARKED").as_deref() == Ok("v457"),
            dir,
            seq: 1,
            last_frame: 0,
            last_poll: now,
            idle: now,
            input: INPUT.load(Relaxed),
            active: None,
            player_used: false,
            drive_enabled: std::env::var("JJAM_QA_DRIVE").as_deref() == Ok("1"),
            stopped: false,
        })
    }

    fn read(&mut self, current: u64, why: &Refusal) -> Option<(u64, Action)> {
        if self.seq > 96 {
            return None;
        }
        let file = self
            .dir
            .join("bench")
            .join(format!("step-{:03}.txt", self.seq));
        if !regular(&file, 1, 64) {
            return None;
        }
        self.seq += 1;
        let text = why.need("command_read", std::fs::read_to_string(file).ok())?;
        let (id, action) = parse_checked(&text, current, self.last_frame, why)?;
        self.last_frame = id;
        let png = self.dir.join(format!("frame-{id}.png"));
        if why.fails("png_file", !regular(&png, 32, 48 * 1024 * 1024))
            || why.fails("png_stale",
                why.need("png_clock", why.need("png_mtime", why.need("png_metadata",
                    png.metadata().ok())?.modified().ok())?.elapsed().ok())? > Duration::from_millis(1200))
        {
            return None;
        }
        if action == Action::Player {
            // The runner also pins this fixture by SHA-256 before writing a step.
            let fixture = self.dir.join("bench/player.png");
            if why.fails("player_fixture_file", !regular(&fixture, 131265, 131265))
                || why.fails("player_png_file", !regular(&png, 131265, 131265))
                || why.fails("player_mismatch",
                    why.need("player_fixture_read", std::fs::read(fixture).ok())?
                        != why.need("player_png_read", std::fs::read(png).ok())?)
            {
                return None;
            }
        }
        Some((id, action))
    }

    pub(super) fn poll(&mut self, real: PadState, keys: bool, holding: bool) -> PadState {
        if self.stopped {
            return real;
        }
        let now = Instant::now();
        let input = INPUT.load(Relaxed);
        // Sample the existing input checks once. A malformed request takes
        // precedence over these flags in the admission chain below.
        let blocked_by = Refusal::default();
        let busy = blocked_by.fails("keys", keys)
            || blocked_by.fails("pad", real.pressed())
            || blocked_by.fails("manual_input", input != self.input)
            || blocked_by.fails("holding", holding)
            || blocked_by.fails("f10", super::f10_open());
        self.input = input;
        if busy {
            self.idle = now;
        }
        let due = now.duration_since(self.last_poll) >= Duration::from_millis(50);
        if !due && self.active.is_none() {
            return real;
        }
        let local_test = self.local_test;
        let blocked = busy || (!local_test && blocked_by.fails("unfocused", !super::host::focused()));
        if blocked {
            self.idle = now;
        }
        let frame = larp_gpu::queue::presented();
        let scene = larp_gpu::fsr::scene_started() || (local_test && crate::vehicle::in_world());
        let drive_enabled = self.drive_enabled;
        let phase = self.phase;
        let parked = self.parked_fixture;
        let running = self.active.map(|s| s.action);
        let allowed = |action: Action, used: bool, why: &Refusal| {
            let entry = matches!(action, Action::Wake | Action::Nudge);
            if entry && !why.passes("entry_order", entry_allowed(action, local_test, phase, running)) {
                return false;
            }
            if why.fails("local_action", local_test && !test_action(action)) { return false; }
            if action == Action::Player {
                return why.passes("player_scene", !scene) && why.passes("player_used", !used);
            }
            let fixture_entry = entry && parked;
            if entry && !why.passes("fixture", fixture_entry) { return false; }
            let menu = why.fails("mouselook_unavailable", !crate::mouselook::installed())
                || why.fails("menu_or_pause", crate::mouselook::menu_or_paused().is_some())
                || why.fails("radial_wheel", crate::mouselook::radial_wheel_active())
                || why.fails("cinematic", if local_test {
                    let d = crate::vehicle::qa_director();
                    !(d == "gameplay" || (entry && d == "non_gameplay"))
                } else { crate::vehicle::is_cinematic_camera_active() })
                || why.fails("minigame_camera", if local_test {
                    let (locked, recent) = crate::mouselook::qa_look_state();
                    locked || (!fixture_entry && !recent)
                } else { crate::mouselook::camera_locked_for_minigame() })
                || why.fails("minigame_triggers", crate::native_actions::minigame_triggers_active());
            if action.driver() {
                use crate::vehicle::Seat;
                // Recheck on every active poll, including the first sample.
                // Driver is a seat classification, not a speed or model ID.
                if !why.passes("drive_disabled", drive_enabled)
                    || !why.passes("scene_missing", scene)
                    || menu
                    || !why.passes("drive_input", real.left_trigger == 0.0 && real.right_trigger == 0.0)
                    || !why.passes("driver_unconfirmed", crate::vehicle::checked_seat() == Some(Seat::Driver))
                    || !why.passes("drive_controls", crate::vehicle::keyboard_driving())
                    || !why.passes("stick_context",
                        crate::native_actions::right_stick_context(|| Seat::Driver)
                            == crate::native_actions::StickContext::Idle)
                {
                    return false;
                }
                // pad_layout returns identity on a stale seat tag. Require the
                // normal trigger routes and reject conflicting sources. Never
                // follow an alternate binding or map a button into a trigger.
                let layout = crate::native_actions::pad_layout(Seat::Driver);
                return why.passes("drive_layout", (0u8..14).all(|key| {
                    let route = layout.source(key);
                    match key {
                        9 | 12 => key == route,
                        _ => route != 9 && route != 12,
                    }
                }));
            }
            // checked_seat requires an in-world player and a known seat state.
            // A scripted stick can take over even before the camera locks.
            let foot = why.passes("scene_missing", scene) && !menu
                && why.passes("on_foot_unconfirmed",
                    qa_foot(crate::vehicle::checked_seat(), parked, entry,
                        local_test && !entry && test_action(action) && !action.driver()))
                && why.passes("stick_context",
                    crate::native_actions::right_stick_context(|| crate::vehicle::Seat::None)
                        == crate::native_actions::StickContext::Idle);
            valid_context(action, scene, menu, foot, used)
        };
        if local_test && due && scene && !blocked && self.active.is_none()
            && now.duration_since(self.idle) >= Duration::from_secs(2)
            && now.duration_since(self.advertised) >= Duration::from_secs(3) {
            self.advertised = now;
            let reason = Refusal::default();
            let can_pan = allowed(Action::PanRight, false, &reason);
            let why = reason.0.get().unwrap_or("ok");
            tracing::info!(frame, can_pan, why, "Jjamppong isolated camera v1");
            let director = crate::vehicle::qa_director();
            let can_wake = !can_pan && allowed(Action::Wake, false, &Refusal::default());
            let can_nudge = !can_pan && allowed(Action::Nudge, false, &Refusal::default());
            tracing::info!(frame, can_wake, can_nudge, director, "Jjamppong isolated wake v1");
            let (locked, recent) = crate::mouselook::qa_look_state();
            let legacy_lock = crate::mouselook::camera_locked_for_minigame();
            let seat = crate::vehicle::checked_seat();
            let diag = Refusal::default();
            let _ = allowed(if phase == 2 { Action::Nudge } else { Action::Wake }, false, &diag);
            let entry_status = diag.0.get().unwrap_or("ok");
            tracing::info!(frame, phase, parked, locked, recent, legacy_lock, ?seat, entry_status, "Jjamppong pilot context v1");
        }
        if due {
            self.last_poll = now;
            if self.dir.join("bench/stop").try_exists().unwrap_or(true) {
                self.stopped = true;
                if let Some(step) = self.active.take() {
                    let seq = step.seq;
                    let interrupted = true;
                    tracing::info!(seq, frame, interrupted, "Jjamppong QA released");
                }
                tracing::info!(frame, "Jjamppong QA stopped");
                return real;
            }
            let seq = self.seq;
            let refusal = Refusal::default();
            let request = self.read(frame, &refusal);
            if seq != self.seq {
                if let Some((id, action)) = request
                    && !blocked
                    && refusal.passes("active_step", self.active.is_none())
                    && refusal.passes("idle_short", now.duration_since(self.idle) >= Duration::from_secs(2))
                    && allowed(action, self.player_used, &refusal)
                {
                    self.player_used |= action == Action::Player;
                    self.phase = 3; // consumed on acceptance, even if interrupted
                    self.active = Some(Step {
                        seq,
                        action,
                        start: frame,
                        at: now,
                    });
                    tracing::info!(seq, id, frame, ?action, "Jjamppong QA started");
                } else {
                    let reason = refusal.0.get().or(blocked_by.0.get()).unwrap_or("unclassified");
                    tracing::info!(seq, frame, reason, "Jjamppong QA refused");
                }
            }
        }
        let Some(step) = self.active else {
            return real;
        };
        let lost = blocked || !allowed(step.action, false, &Refusal::default());
        // Account for time spent reading the request or testing context.
        let sampled = if step.action.driver() { Instant::now() } else { now };
        let complete = frame.checked_sub(step.start).is_some_and(|n| n >= step.action.frames());
        let camera = local_test && test_action(step.action) && step.action != Action::Player;
        let expired = if camera {
            frame < step.start || complete || sampled.duration_since(step.at) >= Duration::from_millis(1250)
        } else { step.finished(sampled, frame) };
        let interrupted = lost || (expired && !complete);
        if interrupted || expired {
            let seq = step.seq;
            self.active = None;
            if local_test && !interrupted {
                self.phase = match step.action {
                    Action::Player => 1, Action::Wake => 2, _ => 3,
                };
            }
            self.idle = sampled;
            tracing::info!(seq, frame, interrupted, "Jjamppong QA released");
            return real;
        }
        step.action.sample()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refuses_stale_repeated_future_and_arbitrary_commands() {
        assert_eq!(
            parse("170 pan-left", 200, 169),
            Some((170, Action::PanLeft))
        );
        for s in [
            "169 walk",
            "201 walk",
            "170 A",
            "170 walk forever",
            "170 walk\n171 back",
            "170 enter",
            "170 1",
        ] {
            assert_eq!(parse(s, 200, 0), None);
        }
        assert_eq!(parse("170 walk", 171, 170), None);
    }
    #[test]
    fn player_is_one_shot_and_movement_requires_world_on_foot() {
        assert!(valid_context(Action::Player, false, true, false, false));
        assert!(!valid_context(Action::Player, true, true, false, false));
        assert!(!valid_context(Action::Player, false, true, false, true));
        for a in [Action::Walk, Action::PanLeft] {
            assert!(!valid_context(a, true, true, true, false));
            assert!(!valid_context(a, false, false, true, true));
            assert!(!valid_context(a, true, false, false, false));
            assert!(valid_context(a, true, false, true, true));
        }
    }
    #[test]
    fn bounded_motion_expires_even_with_no_frames() {
        let at = Instant::now();
        for a in [
            Action::Player,
            Action::Walk,
            Action::Back,
            Action::StrafeLeft,
            Action::StrafeRight,
            Action::PanLeft,
            Action::PanRight,
            Action::TiltUp,
            Action::TiltDown,
        ] {
            let step = Step {
                seq: 1,
                action: a,
                start: 6,
                at,
            };
            assert!(!step.finished(at, 6));
            assert!(step.finished(at, 6 + a.frames()));
            assert!(step.finished(at + Duration::from_millis(651), 6));
            assert!(step.finished(at, 5));
            if a != Action::Player {
                assert_eq!(a.sample().buttons, 0);
            }
            assert_eq!(
                (a.sample().left_trigger, a.sample().right_trigger),
                (0.0, 0.0)
            );
        }
    }
}

#[cfg(test)]
mod refusal_tests {
    use super::*;

    #[test]
    fn records_first_parser_failure_and_retains_inclusive_frame_limit() {
        for (text, code) in [
            ("", "id_missing"),
            ("oops", "id_invalid"),
            ("169", "action_missing"),
            ("169 unknown", "action_invalid"),
            ("169 walk another", "extra_tokens"),
            ("169 walk", "id_reused"),
            ("170 walk", "frame_stale"),
            ("202 walk", "frame_future"),
        ] {
            let why = Refusal::default();
            assert_eq!(parse_checked(text, 201, 169, &why), None);
            assert_eq!(why.0.get(), Some(code));
        }
        let why = Refusal::default();
        assert_eq!(
            parse_checked("171 pan-left", 201, 169, &why),
            Some((171, Action::PanLeft))
        );
        assert_eq!(why.0.get(), None);
    }

    #[test]
    fn diagnostics_only_observe_evaluated_conditions() {
        let why = Refusal::default();
        assert!(why.passes("good", true));
        assert!(!why.fails("good", false));
        assert_eq!(why.need("good", Some(4)), Some(4));
        assert_eq!(why.0.get(), None);
        assert!(why.fails("first", true) || why.fails("second", true));
        assert!(!why.passes("third", false));
        assert_eq!(why.need::<u64>("fourth", None), None);
        assert_eq!(why.0.get(), Some("first"));
    }
}

// Only after PLAYER released cleanly. Another successful or interrupted
// command permanently closes the entry sequence for this trial.
fn entry_allowed(a: Action, local: bool, phase: u8, running: Option<Action>) -> bool {
    local && match running {
        Some(active) => a == active,
        None => matches!((phase,a), (1,Action::Wake) | (2,Action::Nudge)),
    }
}
#[cfg(test)]
#[test]
fn entry_one_shot() {
    use Action::{Wake,Nudge};
    for a in [Wake,Nudge] {
        assert!(test_action(a));
        assert_eq!(a.sample().buttons, 0);
        assert!(a.frames() <= 5);
        for phase in 0..4 {
            assert!(!entry_allowed(a, false, phase, None));
            assert_eq!(entry_allowed(a, true, phase, None), phase == if a == Wake {1} else {2});
        }
        assert!(entry_allowed(a, true, 3, Some(a)));
    }
    assert!(!entry_allowed(Nudge,true,3,Some(Wake)));
    assert_eq!(Wake.sample().left_y, 0.0);
    assert_eq!(Nudge.sample().right_x, 0.0);
}

// A missing vehicle component is not evidence of being on foot. In the
// isolated parked fixture, both PNGs must also match the standing reference
// in the runner before a one-time entry action. Camera-only steps can never
// send throttle, steering or buttons. A known vehicle always vetoes.
fn qa_foot(seat: Option<crate::vehicle::Seat>, parked: bool, entry: bool, view_only: bool) -> bool {
    match seat {
        Some(crate::vehicle::Seat::None) => true,
        Some(_) => false,
        None => parked && (entry || view_only),
    }
}
#[cfg(test)]
#[test]
fn known_vehicle_vetoes_parked_entry() {
    use crate::vehicle::Seat;
    for seat in [Seat::Driver,Seat::Passenger] {
        assert!(!qa_foot(Some(seat),true,true,false));
        assert!(!qa_foot(Some(seat),true,false,true));
    }
    assert!(!qa_foot(None,false,true,true));
    assert!(!qa_foot(None,true,false,false));
    assert!(qa_foot(None,true,true,false));
    assert!(qa_foot(Some(Seat::None),false,false,false));
}
