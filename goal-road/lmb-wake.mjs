import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const pinned=(s,h)=>assert.equal(createHash('sha256').update(s).digest('hex'),h);

// Read the dominant camera separately. A director may be running in the
// background and never own the view. Keep the production predicate unchanged.
export function director(src){
 pinned(src,'dff09acc294db8ea4a08de1bd141f4b02a7178b915483e5ace56a1b38c2851f1');
 return src+'\n'+`
pub(crate) fn qa_director() -> &'static str {
    let base = BASE.load(Ordering::Acquire);
    if base == 0 || !in_play(base) { return "unknown"; }
    // SAFETY: same version-checked .data globals as cinematic_camera_active_in.
    unsafe {
        let read = |off: usize| ((base + off) as *const u64).read_unaligned();
        let current = read(CAM_DOMINANT_DIRECTOR);
        let gameplay = read(CAM_GAMEPLAY_DIRECTOR);
        if !ptr_ok(current) || !ptr_ok(gameplay) { return "unknown"; }
        if current == read(CAM_CINEMATIC_DIRECTOR) || current == read(CAM_CINEMATIC_ALT_DIRECTOR) {
            return "cinematic";
        }
        if current == gameplay { "gameplay" } else { "non_gameplay" }
    }
}
`;
}
export function wake(src){
 pinned(src,'92e44ef9b6230a57e251e8a51f61f8ff4f2d26b0d863f08d8397019297ae4b2e');
 const swap=(a,b)=>{const ss=src.split(a);assert.equal(ss.length,2,a);src=ss.join(b)};
 swap('    Player,\n    PanLeft,','    Player,\n    Wake,\n    Nudge,\n    PanLeft,');
 swap('            "player" => Self::Player,',`            "player" => Self::Player,
            "wake" => Self::Wake,
            "nudge" => Self::Nudge,`);
 swap('            Self::Player => 4,',`            Self::Player | Self::Wake => 4,
            Self::Nudge => 5,`);
 swap('            Self::Player => p.buttons = A,',`            Self::Player => p.buttons = A,
            Self::Wake => p.right_x = 0.55,
            Self::Nudge => p.left_y = 0.55,`);
 swap('matches!(a, Action::Player | Action::PanLeft','matches!(a, Action::Wake | Action::Nudge | Action::Player | Action::PanLeft');
 swap('    advertised: Instant,','    advertised: Instant,\n    phase: u8,');
 swap('            advertised: now,','            advertised: now,\n            phase: 0,');
 swap('        let allowed = |action: Action, used: bool, why: &Refusal| {',`        let phase = self.phase;
        let running = self.active.map(|s| s.action);
        let allowed = |action: Action, used: bool, why: &Refusal| {
            let entry = matches!(action, Action::Wake | Action::Nudge);
            if entry && !why.passes("entry_order", entry_allowed(action, local_test, phase, running)) {
                return false;
            }`);
 swap('                || why.fails("cinematic", crate::vehicle::is_cinematic_camera_active())',`                || why.fails("cinematic", if local_test {
                    let d = crate::vehicle::qa_director();
                    !(d == "gameplay" || (entry && d == "non_gameplay"))
                } else { crate::vehicle::is_cinematic_camera_active() })`);
 swap('            tracing::info!(frame, can_pan, why, "Jjamppong isolated camera v1");',`            tracing::info!(frame, can_pan, why, "Jjamppong isolated camera v1");
            let director = crate::vehicle::qa_director();
            let can_wake = !can_pan && allowed(Action::Wake, false, &Refusal::default());
            let can_nudge = !can_pan && allowed(Action::Nudge, false, &Refusal::default());
            tracing::info!(frame, can_wake, can_nudge, director, "Jjamppong isolated wake v1");`);
 swap('                    self.player_used |= action == Action::Player;',`                    self.player_used |= action == Action::Player;
                    self.phase = 3; // consumed on acceptance, even if interrupted`);
 swap('            self.active = None;\n            self.idle = sampled;',`            self.active = None;
            if local_test && !interrupted {
                self.phase = match step.action {
                    Action::Player => 1, Action::Wake => 2, _ => 3,
                };
            }
            self.idle = sampled;`);
 return src+`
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
`;
}
