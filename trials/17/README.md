# 17차 · RT 참조 보호를 켜고 정차 구간 측정

**측정**

FSR Quality로 1분간 평균 37.208 FPS와 하위 1% 35.286 FPS를 기록했다. 월드 진입 중 참조 거절과 RT 실행 지점 누락이 있었으나 본 측정을 감싼 보고에서는 둘 다 0건이었다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.014초 | 2233 | 37.208 | 35.286 | 27.996 | 29.545 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[17/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `51755f129d6b3bea60ba9ef05398f24b5b29a7fba761d48e569308681ef8dfa4`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/cardmem.rs`
- `crates/larp-gpu/src/host.rs`
- `crates/larp-gpu/src/renderopt.rs` · 원본 사용
- `crates/larp-gpu/src/rt.rs`
- `crates/larp-gpu/src/sparse.rs`
- `crates/larp-gpu/src/tile_log.rs`
- `crates/larp-gpu/src/vram_idle.rs`

### 이전 실행 설정과의 차이

- `anchorMode` `미지정` → `"Guard"`
- `hostMap` `"base"` → `미지정`
- `rtPace` `미지정` → `false`

### 이 차수에 배치한 실험 도구

- [lmb-anchor-check.mjs](../../goal-road/lmb-anchor-check.mjs)
- [lmb-anchor-metrics.mjs](../../goal-road/lmb-anchor-metrics.mjs)
- [lmb-anchor-pilot.test.mjs](../../goal-road/lmb-anchor-pilot.test.mjs)
- [lmb-anchor.mjs](../../goal-road/lmb-anchor.mjs)
- [lmb-anchor.rs](../../goal-road/lmb-anchor.rs)
- [lmb-anchor.test.mjs](../../goal-road/lmb-anchor.test.mjs)
- [lmb-pace-replay.rs](../../goal-road/lmb-pace-replay.rs)
- [lmb-pace.mjs](../../goal-road/lmb-pace.mjs)
- [lmb-pace.rs](../../goal-road/lmb-pace.rs)
- [lmb-probe.rs](../../goal-road/lmb-probe.rs)
- [lmb-proof.mjs](../../goal-road/lmb-proof.mjs)
