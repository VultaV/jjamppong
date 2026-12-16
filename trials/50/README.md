# 50차 · 분리된 RT 힙의 반환 지연을 하드웨어에서 검증

**하드웨어 시험**

RX 9070 XT에서 분리된 힙의 추가 보관과 반환 검사 네 건을 모두 통과했고 릴리스 빌드를 완료했다. 게임은 실행하지 않아 중단 해결 여부와 성능 및 화질은 미확인이다.

46차 소스에서 분리된 RT 힙의 반환만 지연하는 선택 옵션 `JJAM_RT_DETACH_HOLD`를 추가했습니다. 기본값은 꺼짐입니다. 추가 보관량은 최대 192 MiB였으며 시험에서 힙 48개를 모두 반환했습니다. 실제 게임 성능 측정은 하지 않았습니다.

[판정과 수치](result.json) · [이력과 출처](../../README.md)

## 소스 복원

`[50/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `0319850248fbf2025c29ff9c31a44b175b53cedcd519a8002c17866b2d435ee9`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/heaps.rs`
- `crates/larp-gpu/src/heaps/release_delay.rs`
- `crates/larp-gpu/src/host.rs`

### 이 차수에 배치한 실험 도구

- [lmb-fixed-hold50.rs](../../goal-road/lmb-fixed-hold50.rs)
- [lmb-frames-view.mjs](../../goal-road/lmb-frames-view.mjs)
- [lmb-hold50-probe.mjs](../../goal-road/lmb-hold50-probe.mjs)
- [lmb-hold50-probe.rs](../../goal-road/lmb-hold50-probe.rs)
- [lmb-hold50.mjs](../../goal-road/lmb-hold50.mjs)
- [lmb-hold50.test.mjs](../../goal-road/lmb-hold50.test.mjs)
- [lmb-input.mjs](../../goal-road/lmb-input.mjs)
- [lmb-ir-order.test.mjs](../../goal-road/lmb-ir-order.test.mjs)
- [lmb-proof50.mjs](../../goal-road/lmb-proof50.mjs)
- [lmb-proof50.test.mjs](../../goal-road/lmb-proof50.test.mjs)
- [lmb-report.mjs](../../goal-road/lmb-report.mjs)
- [lmb-stage50.mjs](../../goal-road/lmb-stage50.mjs)
- [lmb-storage.mjs](../../goal-road/lmb-storage.mjs)
- [lmb-storage.test.mjs](../../goal-road/lmb-storage.test.mjs)
- [pilot-check.mjs](../../goal-road/pilot-check.mjs)
- [pilot-quality.mjs](../../goal-road/pilot-quality.mjs)
- [qs-memory.ps1](../../goal-road/qs-memory.ps1)
- [seed.mjs](../../goal-road/seed.mjs)
- [vram-package.mjs](../../goal-road/vram-package.mjs)
- [warm.mjs](../../goal-road/warm.mjs)
- [water-auto.mjs](../../goal-road/water-auto.mjs)
- [water-pilot.mjs](../../goal-road/water-pilot.mjs)
- [water-run.mjs](../../goal-road/water-run.mjs)
- [water-stage.mjs](../../goal-road/water-stage.mjs)
