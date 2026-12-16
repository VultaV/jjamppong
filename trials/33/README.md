# 33차 · 그림자 계산에 8레인 연산 적용

**측정**

LARP More Better의 최솟값과 최댓값 및 합계 계산을 그림자 셰이더 하나에 적용했다. 해당 단계의 시간은 29차보다 약 0.013ms 짧았고 측정 범위는 겹쳤다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.022초 | 2146 | 35.753 | 33.286 | 29.531 | 31.322 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[33/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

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
- `waveShadow` `미지정` → `"f3cd6d98a3f6a19145c88b9c364c40a33cd0fde06abd0dcdf065d7496da90c49"`

### 이 차수에 배치한 실험 도구

- [lmb-33-arm.mjs](../../goal-road/lmb-33-arm.mjs)
- [lmb-pass-intake.mjs](../../goal-road/lmb-pass-intake.mjs)
- [lmb-pass-intake.test.mjs](../../goal-road/lmb-pass-intake.test.mjs)
- [lmb-pass-pairs.mjs](../../goal-road/lmb-pass-pairs.mjs)
- [lmb-wave-pack.mjs](../../goal-road/lmb-wave-pack.mjs)
- [lmb-wave-pack.test.mjs](../../goal-road/lmb-wave-pack.test.mjs)
- [lmb-wave-review.mjs](../../goal-road/lmb-wave-review.mjs)
- [lmb-wave-review.test.mjs](../../goal-road/lmb-wave-review.test.mjs)
- [lmb-wave8.mjs](../../goal-road/lmb-wave8.mjs)
