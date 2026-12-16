# 07차 · FSR Quality 정차 성능 기준 측정

**측정**

내부 2560×1440에서 4K로 출력해 조작 후 30초 동안 평균 36.499 FPS를 기록했다. 하드웨어 RT를 켜고 프레임 생성을 껐다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 30.001초 | 1095 | 36.499 | 32.412 | 29.115 | 43.203 |

조작 후 첫 2초를 제외한 정차 구간입니다. 자동 캡처 비용이 포함됩니다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[07/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `5c1bfcd7f2e0b018fe6a5b9e7484a1c66161dc97a71449110f2a893f03aba7c5`입니다.

### 직전 차수에서 달라진 소스

- `apps/larp/src/hooks.rs`
- `apps/larp/src/run.rs` · 원본 사용
- `crates/larp-gpu/src/draw.rs`
- `crates/larp-gpu/src/host.rs`
- `crates/larp-hle/src/modules/gameinput/bench.rs`
- `crates/larp-ultrawide/src/lib.rs` · 원본 사용
- `crates/larp-ultrawide/src/options.rs` · 원본 사용
- `crates/larp-ultrawide/src/patches.rs` · 원본 사용

### 이전 실행 설정과의 차이

- `LARP_FRAME_RATE` `"30"` → `"60"`
- `LARP_UPSCALER` `"off"` → `"fsr"`
- `LARP_UPSCALER_SCALE` `미지정` → `"0.6666666666666666"`
- `cap` `30` → `60`
- `fsrTimes` `미지정` → `false`
- `guardProfile` `true` → `false`
- `mode` `"off"` → `"quality"`
- `profile` `"4k30"` → `"4k60"`
- `requiredExtent` `"3840x2160"` → `"2560x1440"`
- `requiredPages` `32768` → `미지정`
- `scale` `null` → `0.6666666666666666`
- `titleScale` `"1/1"` → `"default"`

### 이 차수에 배치한 실험 도구

- [pilot-pair.mjs](../../goal-road/pilot-pair.mjs)
