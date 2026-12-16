# 01차 · PLAYER 자동 선택 검증

**일부 확인**

네이티브 4K에서 기준 화면 두 장을 확인하고 게임 내부 입력으로 PLAYER를 통과했다. 차량 옆에서 일반 시점 신호가 없어 추가 입력을 중단했다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[01/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `4b5887a3e1db3f7391d9156ef12275391448576d7fbe5efb5dd61fdaec574c68`입니다.

### VODKA 기준 커밋과 다른 소스

- `apps/larp/src/hooks.rs`
- `apps/larp/src/main.rs`
- `apps/larp/src/run.rs`
- `crates/larp-game/src/settings.rs`
- `crates/larp-gpu/src/barriers.rs`
- `crates/larp-gpu/src/cardmem.rs`
- `crates/larp-gpu/src/cardzones.rs`
- `crates/larp-gpu/src/descriptor/host.rs`
- `crates/larp-gpu/src/dlssfg.rs`
- `crates/larp-gpu/src/draw.rs`
- `crates/larp-gpu/src/frametimes.rs`
- `crates/larp-gpu/src/fsr.rs`
- `crates/larp-gpu/src/gitrace.rs`
- `crates/larp-gpu/src/halves.rs`
- `crates/larp-gpu/src/heaps.rs`
- `crates/larp-gpu/src/heaps/packing.rs`
- `crates/larp-gpu/src/host.rs`
- `crates/larp-gpu/src/host/wait_test_support.rs`
- `crates/larp-gpu/src/hostmem.rs`
- `crates/larp-gpu/src/hostmem/age.rs`
- `crates/larp-gpu/src/indirect.rs`
- `crates/larp-gpu/src/indirect/fog.hlsl`
- `crates/larp-gpu/src/indirect/fog.rs`
- `crates/larp-gpu/src/lib.rs`
- `crates/larp-gpu/src/list/thin.rs`
- `crates/larp-gpu/src/lmb_budget.rs`
- `crates/larp-gpu/src/lmb_discard.rs`
- `crates/larp-gpu/src/mip_bias.rs`
- `crates/larp-gpu/src/mips.rs`
- `crates/larp-gpu/src/mips/packing.rs`
- `crates/larp-gpu/src/ownedslab.rs`
- `crates/larp-gpu/src/pager.rs`
- `crates/larp-gpu/src/pipeline.rs`
- `crates/larp-gpu/src/pipeline/host.rs`
- `crates/larp-gpu/src/pipeline/make.rs`
- `crates/larp-gpu/src/pipeline/manifest.rs`
- `crates/larp-gpu/src/poolheap.rs`
- `crates/larp-gpu/src/poolheap/demand.rs`
- `crates/larp-gpu/src/poolheap/exact.rs`
- `crates/larp-gpu/src/poolheap/live.rs`
- `crates/larp-gpu/src/poolheap/live/device.rs`
- `crates/larp-gpu/src/queue.rs`
- `crates/larp-gpu/src/resource.rs`
- `crates/larp-gpu/src/rt.rs`
- `crates/larp-gpu/src/sampler.rs`
- `crates/larp-gpu/src/shader_cache.rs`
- `crates/larp-gpu/src/shader_replace.rs`
- `crates/larp-gpu/src/shadow_report.rs`
- `crates/larp-gpu/src/sparse.rs`
- `crates/larp-gpu/src/texture.rs`
- `crates/larp-gpu/src/vram_idle.rs`
- `crates/larp-gpu/src/water_interval.rs`
- `crates/larp-gpu/src/water_report.rs`
- `crates/larp-hle/src/modules/gameinput.rs`
- `crates/larp-hle/src/modules/gameinput/bench.rs`
- `crates/larp-hle/src/settings.rs`
- `crates/larp-hle/src/vehicle.rs`
- `crates/larp-shader/src/emit/by_hash.rs`
- `crates/larp-shader/src/emit/host.rs`
- `crates/larp-shader/src/emit/lower.rs`
- `crates/larp-shader/src/emit/mod.rs`
- `crates/larp-shader/src/lib.rs`
- `crates/larp-ultrawide/src/lib.rs`
- `crates/larp-ultrawide/src/options.rs`
- `crates/larp-ultrawide/src/patches.rs`

### 이 차수에 배치한 실험 도구

- [atlas-pad.mjs](../../goal-road/atlas-pad.mjs)
- [calibration-profile.mjs](../../goal-road/calibration-profile.mjs)
- [camera-shift.mjs](../../goal-road/camera-shift.mjs)
- [camera-shift.test.mjs](../../goal-road/camera-shift.test.mjs)
- [check_cache.rs](../../goal-road/check_cache.rs)
- [compile-flags.mjs](../../goal-road/compile-flags.mjs)
- [diagnostic.mjs](../../goal-road/diagnostic.mjs)
- [drive.mjs](../../goal-road/drive.mjs)
- [flag-uint.mjs](../../goal-road/flag-uint.mjs)
- [launch-atlas.mjs](../../goal-road/launch-atlas.mjs)
- [launch.mjs](../../goal-road/launch.mjs)
- [lmb-budget.mjs](../../goal-road/lmb-budget.mjs)
- [lmb-budget.rs](../../goal-road/lmb-budget.rs)
- [lmb-camera.template.html](../../goal-road/lmb-camera.template.html)
- [lmb-discard.mjs](../../goal-road/lmb-discard.mjs)
- [lmb-discard.rs](../../goal-road/lmb-discard.rs)
- [lmb-pilot.mjs](../../goal-road/lmb-pilot.mjs)
- [lmb-report.test.mjs](../../goal-road/lmb-report.test.mjs)
- [native-builds.mjs](../../goal-road/native-builds.mjs)
- [native-check.mjs](../../goal-road/native-check.mjs)
- [native-modes.mjs](../../goal-road/native-modes.mjs)
- [native-submit.mjs](../../goal-road/native-submit.mjs)
- [off-resolution.mjs](../../goal-road/off-resolution.mjs)
- [offresults.mjs](../../goal-road/offresults.mjs)
- [pad.mjs](../../goal-road/pad.mjs)
- [prepare-atlas.mjs](../../goal-road/prepare-atlas.mjs)
- [prepare60.mjs](../../goal-road/prepare60.mjs)
- [rdna-memory.ps1](../../goal-road/rdna-memory.ps1)
- [rig/bench.rs](../../goal-road/rig/bench.rs)
- [shadow-local.mjs](../../goal-road/shadow-local.mjs)
- [trials.mjs](../../goal-road/trials.mjs)
- [visibility-uint.mjs](../../goal-road/visibility-uint.mjs)
- [vram-ceiling.mjs](../../goal-road/vram-ceiling.mjs)
- [vram-plan.mjs](../../goal-road/vram-plan.mjs)
- [vram-results.mjs](../../goal-road/vram-results.mjs)
- [vram-run.mjs](../../goal-road/vram-run.mjs)
- [vram-trend.mjs](../../goal-road/vram-trend.mjs)
- [water-interval.rs](../../goal-road/water-interval.rs)
- [water-log.mjs](../../goal-road/water-log.mjs)
- [water-pilot.test.mjs](../../goal-road/water-pilot.test.mjs)
- [water-report.rs](../../goal-road/water-report.rs)
