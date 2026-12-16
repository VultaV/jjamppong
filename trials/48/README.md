# 48차 · 상세 GPU 계측을 끄고 네이티브 4K 재측정

**측정**

평균 26.578 FPS와 하위 1% 25.320 FPS를 기록했다. 하위 1% 잠정 기준은 넘었지만 측정한 1,595프레임 중 33.33ms 안에 표시된 프레임은 없었다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.012초 | 1595 | 26.578 | 25.320 | 39.120 | 39.877 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[48/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `8cd3b03d0af50e4ab67bd49b6f61d127a33064cf7be1e2c41e71d10d8c2f20c0`입니다.

### 직전 차수에서 달라진 소스

- `apps/larp/src/hooks.rs`
- `apps/larp/src/run.rs`
- `crates/larp-hle/src/modules/gameinput/bench.rs`
- `crates/larp-ultrawide/src/lib.rs`
- `crates/larp-ultrawide/src/options.rs`
- `crates/larp-ultrawide/src/patches.rs`

### 이전 실행 설정과의 차이

- `LARP_FRAME_RATE` `"60"` → `"30"`
- `LARP_UPSCALER` `"fsr"` → `"off"`
- `LARP_UPSCALER_SCALE` `"0.6666666666666666"` → `미지정`
- `cap` `60` → `30`
- `fsrTimes` `false` → `미지정`
- `guardProfile` `false` → `true`
- `mode` `"quality"` → `"off"`
- `profile` `"4k60"` → `"4k30"`
- `requiredExtent` `"2560x1440"` → `"3840x2160"`
- `requiredPages` `미지정` → `32768`
- `scale` `0.6666666666666666` → `null`
- `titleScale` `"default"` → `"1/1"`

### 이 차수에 배치한 실험 도구

- [lmb-48-targets.mjs](../../goal-road/lmb-48-targets.mjs)
- [lmb-native48-review.mjs](../../goal-road/lmb-native48-review.mjs)
- [lmb-native48-review.test.mjs](../../goal-road/lmb-native48-review.test.mjs)
- [lmb-native48-route.test.mjs](../../goal-road/lmb-native48-route.test.mjs)
- [lmb-upload-check.cpp](../../goal-road/lmb-upload-check.cpp)
