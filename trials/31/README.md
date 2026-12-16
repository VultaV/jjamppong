# 31차 · 수면 조명 구역 분류 조건 수정

**측정**

수면 조명 탐색을 끝내는 조건을 원본 연산에 맞추고 게임에서 수정한 셰이더의 사용을 확인했다. 신고된 수면의 검은 블록이 해소됐는지는 확인하지 못했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.004초 | 2133 | 35.548 | 33.108 | 29.733 | 31.061 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[31/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

- `apps/larp/src/hooks.rs`
- `apps/larp/src/run.rs` · 원본 사용
- `crates/larp-hle/src/modules/gameinput/bench.rs`
- `crates/larp-ultrawide/src/lib.rs` · 원본 사용
- `crates/larp-ultrawide/src/options.rs` · 원본 사용
- `crates/larp-ultrawide/src/patches.rs` · 원본 사용

### 이전 실행 설정과의 차이

- `LARP_FRAME_RATE` `"30"` → `"60"`
- `LARP_UPSCALER` `"off"` → `"fsr"`
- `LARP_UPSCALER_SCALE` `미지정` → `"0.6666666666666666"`
- `cap` `30` → `60`
- `fsrTimes` `미지정` → `true`
- `guardProfile` `true` → `false`
- `mode` `"off"` → `"quality"`
- `profile` `"4k30"` → `"4k60"`
- `requiredExtent` `"3840x2160"` → `"2560x1440"`
- `requiredPages` `32768` → `미지정`
- `scale` `null` → `0.6666666666666666`
- `titleScale` `"1/1"` → `"default"`
- `waterSlice` `미지정` → `"cb9e0b479343a9f2ba059ff34373174924d424c22fca8d64a353608484bf2a51"`

### 이 차수에 배치한 실험 도구

- [lmb-31-arm.mjs](../../goal-road/lmb-31-arm.mjs)
- [lmb-water-compile.mjs](../../goal-road/lmb-water-compile.mjs)
- [lmb-water-compile.test.mjs](../../goal-road/lmb-water-compile.test.mjs)
- [lmb-water-frames.mjs](../../goal-road/lmb-water-frames.mjs)
- [lmb-water-incident.mjs](../../goal-road/lmb-water-incident.mjs)
- [lmb-water-incident.test.mjs](../../goal-road/lmb-water-incident.test.mjs)
- [lmb-water-pack.mjs](../../goal-road/lmb-water-pack.mjs)
- [lmb-water-pack.test.mjs](../../goal-road/lmb-water-pack.test.mjs)
- [lmb-water-proof.mjs](../../goal-road/lmb-water-proof.mjs)
- [lmb-water-proof.test.mjs](../../goal-road/lmb-water-proof.test.mjs)
- [lmb-water-review.mjs](../../goal-road/lmb-water-review.mjs)
- [lmb-water-review.test.mjs](../../goal-road/lmb-water-review.test.mjs)
- [water-grid.test.mjs](../../goal-road/water-grid.test.mjs)
