# 19차 · 네이티브 4K에서 RT 참조 보호 측정

**측정**

FSR과 프레임 생성을 끄고 정차 구간에서 평균 27.008 FPS와 하위 1% 25.589 FPS를 기록했다. 하위 1% 잠정 기준을 넘었으나 평균 30 FPS에는 미달했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.019초 | 1621 | 27.008 | 25.589 | 38.503 | 40.607 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[19/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `38fb5ffa73cbc4efc76fd9626cb24cf6314a4f480647b3bc6a01a85fd3bdac04`입니다.

### 직전 차수에서 달라진 소스

- `apps/larp/src/hooks.rs`
- `apps/larp/src/run.rs`
- `crates/larp-gpu/src/barriers.rs`
- `crates/larp-gpu/src/host.rs`
- `crates/larp-gpu/src/host/wait_test_support.rs`
- `crates/larp-hle/src/modules/gameinput/bench.rs`
- `crates/larp-ultrawide/src/lib.rs`
- `crates/larp-ultrawide/src/options.rs`
- `crates/larp-ultrawide/src/patches.rs`

### 이전 실행 설정과의 차이

- `LARP_FRAME_RATE` `"60"` → `"30"`
- `LARP_UPSCALER` `"fsr"` → `"off"`
- `LARP_UPSCALER_SCALE` `"0.6666666666666666"` → `미지정`
- `cap` `60` → `30`
- `cardSnapshot` `true` → `미지정`
- `fsrTimes` `false` → `미지정`
- `guardProfile` `false` → `true`
- `mode` `"quality"` → `"off"`
- `profile` `"4k60"` → `"4k30"`
- `requiredExtent` `"2560x1440"` → `"3840x2160"`
- `requiredPages` `미지정` → `32768`
- `scale` `0.6666666666666666` → `null`
- `titleScale` `"default"` → `"1/1"`

### 이 차수에 배치한 실험 도구

- [lmb-lab-rates.mjs](../../goal-road/lmb-lab-rates.mjs)
- [lmb-lab-rates.test.mjs](../../goal-road/lmb-lab-rates.test.mjs)
- [lmb-trials-view.mjs](../../goal-road/lmb-trials-view.mjs)
- [native-control.test.mjs](../../goal-road/native-control.test.mjs)
- [native-review-minute.test.mjs](../../goal-road/native-review-minute.test.mjs)
- [native-route.test.mjs](../../goal-road/native-route.test.mjs)
