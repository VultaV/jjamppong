import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const pin=(s,h)=>assert.equal(createHash('sha256').update(s).digest('hex'),h);

// The public minigame predicate also considers an idle mouse to be locked.
// Report the title lock separately from a gap in mouse camera samples.
export function lookInfo(src){
 pin(src,'41e7587826a05b00b9a76759f004932e0505049661b42c30599088aa2972c872');
 return src+'\n'+`
pub(crate) fn qa_look_state() -> (bool,bool) {
    let last = LAST_LOOK_US.load(Ordering::Relaxed);
    let recent = last != 0 && now_us().saturating_sub(last) < MINIGAME_LOCK_US;
    (LOOK_LOCKED_BY_BLOCK.load(Ordering::Relaxed), recent)
}
`;
}
export function idle(src){
 pin(src,'9c4d6da5ea3b58c219d2087f5464262f41aa826f47563b1eeb9ae68b187bc68c');
 const swap=(a,b)=>{const parts=src.split(a);assert.equal(parts.length,2,a);src=parts.join(b)};
 swap('    phase: u8,','    phase: u8,\n    parked_fixture: bool,');
 swap('            phase: 0,',`            phase: 0,
            parked_fixture: local_test && std::env::var("JJAM_QA_PARKED").as_deref() == Ok("v457"),`);
 swap('        let phase = self.phase;',`        let phase = self.phase;
        let parked = self.parked_fixture;`);
 swap('            let menu = why.fails("mouselook_unavailable", !crate::mouselook::installed())',`            let fixture_entry = entry && parked;
            if entry && !why.passes("fixture", fixture_entry) { return false; }
            let menu = why.fails("mouselook_unavailable", !crate::mouselook::installed())`);
 swap('                || why.fails("minigame_camera", crate::mouselook::camera_locked_for_minigame())',`                || why.fails("minigame_camera", if local_test {
                    let (locked, recent) = crate::mouselook::qa_look_state();
                    locked || (!fixture_entry && !recent)
                } else { crate::mouselook::camera_locked_for_minigame() })`);
 swap('                    crate::vehicle::checked_seat() == Some(crate::vehicle::Seat::None))',`                    qa_foot(crate::vehicle::checked_seat(), parked, entry,
                        local_test && !entry && test_action(action) && !action.driver()))`);
 swap('            tracing::info!(frame, can_wake, can_nudge, director, "Jjamppong isolated wake v1");',`            tracing::info!(frame, can_wake, can_nudge, director, "Jjamppong isolated wake v1");
            let (locked, recent) = crate::mouselook::qa_look_state();
            let legacy_lock = crate::mouselook::camera_locked_for_minigame();
            let seat = crate::vehicle::checked_seat();
            let diag = Refusal::default();
            let _ = allowed(if phase == 2 { Action::Nudge } else { Action::Wake }, false, &diag);
            let entry_status = diag.0.get().unwrap_or("ok");
            tracing::info!(frame, phase, parked, locked, recent, legacy_lock, ?seat, entry_status, "Jjamppong pilot context v1");`);
 return src+`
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
`;
}
