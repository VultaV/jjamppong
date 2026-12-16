# 30차 · 네이티브 4K 계측 종료 시점 점검

**측정 제외**

마지막 입력 뒤 진단 기록이 집계 구간 끝까지 이어지지 않아 측정에서 제외했다. 제어기가 후속 기록을 기다리도록 수정했다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[30/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `cba83cdf48d7f4851d0041f07ac06543a36265e6d6afd0d73232acfe2d90a28b`입니다.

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

### 이 차수에 배치한 실험 도구

- [native-profile-metrics.test.mjs](../../goal-road/native-profile-metrics.test.mjs)
- [native-profile-routing.test.mjs](../../goal-road/native-profile-routing.test.mjs)
- [pilot-drain.test.mjs](../../goal-road/pilot-drain.test.mjs)
