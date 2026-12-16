# 32차 · 네이티브 4K와 FSR Quality의 GPU 비용 비교

**측정**

네이티브 4K에서 평균 26.209 FPS와 하위 1% 24.746 FPS를 기록했다. 29차보다 컴퓨트 처리에 프레임당 8.930ms가 더 걸렸다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.018초 | 1573 | 26.209 | 24.746 | 39.968 | 41.150 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[32/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `cba83cdf48d7f4851d0041f07ac06543a36265e6d6afd0d73232acfe2d90a28b`입니다.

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
- `fsrTimes` `true` → `미지정`
- `guardProfile` `false` → `true`
- `mode` `"quality"` → `"off"`
- `profile` `"4k60"` → `"4k30"`
- `requiredExtent` `"2560x1440"` → `"3840x2160"`
- `requiredPages` `미지정` → `32768`
- `scale` `0.6666666666666666` → `null`
- `titleScale` `"default"` → `"1/1"`
- `waterSlice` `"cb9e0b479343a9f2ba059ff34373174924d424c22fca8d64a353608484bf2a51"` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-native-cost.mjs](../../goal-road/lmb-native-cost.mjs)
- [lmb-native-cost.test.mjs](../../goal-road/lmb-native-cost.test.mjs)
