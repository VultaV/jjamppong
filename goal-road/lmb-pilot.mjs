import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

// All changes are confined to the existing in-process QA pad. Do not alter
// physical input sampling, keyboard routing or focus in any other app.
export function patchPilot(src) {
 assert.equal(createHash('sha256').update(src).digest('hex'),'73011e3a85eca566792c2a3d7201d0b4dc705b0e2086846d233b924312414f02');
 const swap=(old,s)=>{
   const split=src.split(old);
   assert.equal(split.length,2,old);
   src=split.join(s);
 };
 const helper=[
 '/// Only deterministic test actions can run independently of desktop focus.',
 '/// The normal live pad and every physical device keep their existing routing.',
 'fn test_action(a: Action) -> bool {',
 '    matches!(a, Action::Player | Action::PanLeft | Action::PanRight | Action::TiltUp | Action::TiltDown)',
 '}',
 '',
 'fn isolated(dir: &Path) -> bool {',
 '    if std::env::var("JJAM_QA_LOCAL").as_deref() != Ok("1")',
 '        || std::env::var("LARP_NO_MODS").as_deref() != Ok("1")',
 '        || std::env::var_os("JJAM_QA_DRIVE").is_some() { return false; }',
 '    let Some(root) = dir.ancestors().nth(3) else { return false };',
 '    let Some(data) = std::env::var_os("LARP_DATA_DIR").map(PathBuf::from) else { return false };',
 '    let Some(arm) = data.parent().and_then(Path::file_name).and_then(|s| s.to_str()) else { return false };',
 '    root.ends_with("play-lmb") && dir.parent().and_then(Path::parent) == Some(root.join("logs").as_path())',
 '        && arm.strip_prefix("pad-").and_then(|s| s.parse::<u8>().ok()).is_some_and(|n| (1..=99).contains(&n))',
 '        && data == root.join("tests").join(arm).join("data")',
 '        && dir.parent().and_then(Path::file_name).and_then(|s| s.to_str()).is_some_and(|s| s.ends_with(&format!("-4k30-lmb-{arm}")))',
 '        && regular(&dir.join("bench/player.png"), 131265, 131265)',
 '}',
 '',
 '#[cfg(test)]',
 '#[test]',
 'fn pilot_camera_only() {',
 '    for a in [Action::Player,Action::PanLeft,Action::PanRight,Action::TiltUp,Action::TiltDown] { assert!(test_action(a)); }',
 '    for a in [Action::Walk,Action::Back,Action::StrafeLeft,Action::StrafeRight,Action::SteerLeft,Action::Drive12,Action::Reverse20] { assert!(!test_action(a)); }',
 '}',
 '',
 ].join('\n');
 swap('pub(super) struct Rig {',helper+'pub(super) struct Rig {\n    local_test: bool,');
 swap('        tracing::info!("Jjamppong QA pad ready");',[
   '        let local_test = isolated(&dir);',
   '        if local_test { tracing::info!("Jjamppong isolated pad v1"); }',
   '        tracing::info!("Jjamppong QA pad ready");',
 ].join('\n'));
 swap('        Some(Self {\n            dir,','        Some(Self {\n            local_test,\n            dir,');
 swap('let blocked = busy || blocked_by.fails("unfocused", !super::host::focused());',
      'let local_test = self.local_test;\n        let blocked = busy || (!local_test && blocked_by.fails("unfocused", !super::host::focused()));');
 swap('let allowed = |action: Action, used: bool, why: &Refusal| {',[
      'let allowed = |action: Action, used: bool, why: &Refusal| {',
      '            if why.fails("local_action", local_test && !test_action(action)) { return false; }',
 ].join('\n'));
 return src;
}

// Native rendering does not dispatch FSR. Only local QA camera steps may
// take the native gameplay signal or the longer low-FPS deadline.
export function patchCamera(src){
 assert.equal(createHash('sha256').update(src).digest('hex'),'cf4ea4955b7c305526140a9fcd0598d81b36d246c364df7daa8af8c30f37d040');
 const swap=(a,b)=>{
   const parts=src.split(a);assert.equal(parts.length,2,a);src=parts.join(b);
 };
 swap('let scene = larp_gpu::fsr::scene_started();',
   'let scene = larp_gpu::fsr::scene_started() || (local_test && crate::vehicle::in_world());');
 swap('let expired = step.finished(sampled, frame);',[
   'let camera = local_test && test_action(step.action) && step.action != Action::Player;',
   '        let expired = if camera {',
   '            frame < step.start || complete || sampled.duration_since(step.at) >= Duration::from_millis(1250)',
   '        } else { step.finished(sampled, frame) };',
 ].join('\n'));
 swap('        if due {\n            self.last_poll = now;',[
   '        if local_test && due && scene && !blocked && self.active.is_none()',
   '            && now.duration_since(self.idle) >= Duration::from_secs(2)',
   '            && now.duration_since(self.advertised) >= Duration::from_secs(3) {',
   '            self.advertised = now;',
   '            let reason = Refusal::default();',
   '            let can_pan = allowed(Action::PanRight, false, &reason);',
   '            let why = reason.0.get().unwrap_or("ok");',
   '            tracing::info!(frame, can_pan, why, "Jjamppong isolated camera v1");',
   '        }',
   '        if due {',
   '            self.last_poll = now;',
 ].join('\n'));
 swap('    local_test: bool,','    local_test: bool,\n    advertised: Instant,');
 swap('            local_test,\n            dir,','            local_test,\n            advertised: now,\n            dir,');
 return src;
}
