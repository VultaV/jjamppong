# 49차 · 작은 복사 병합 간격 변경 후 GPU 중단 기록

**GPU 장치 손실**

병합 허용 간격을 4,096바이트로 바꾼 시험에서 월드 로딩 중 GPU 장치 손실이 발생했다. 44차와 첫 미완료 명령의 종류가 같았으나 특정 셰이더나 병합 간격을 원인으로 확정하지 않았다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[49/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `c84fdb8b117c170f48e986acd015ca84fd74331a0aa89e3bad30af29587b6c1b`입니다.

### 직전 차수에서 달라진 소스

- `apps/larp/src/hooks.rs`
- `apps/larp/src/run.rs` · 원본 사용
- `crates/larp-hle/src/modules/gameinput/bench.rs`
- `crates/larp-ultrawide/src/lib.rs` · 원본 사용
- `crates/larp-ultrawide/src/options.rs` · 원본 사용
- `crates/larp-ultrawide/src/patches.rs` · 원본 사용

### 이전 실행 설정과의 차이

- `JJAM_GPU_SUMS` `미지정` → `"1"`
- `LARP_CARD_TIMES` `"0"` → `"1"`
- `LARP_FRAME_RATE` `"30"` → `"60"`
- `LARP_HEAP_GAP` `미지정` → `"4096"`
- `LARP_UPSCALER` `"off"` → `"fsr"`
- `LARP_UPSCALER_SCALE` `미지정` → `"0.6666666666666666"`
- `cap` `30` → `60`
- `cardTimes` `false` → `true`
- `fsrTimes` `미지정` → `true`
- `guardProfile` `true` → `false`
- `mode` `"off"` → `"quality"`
- `profile` `"4k30"` → `"4k60"`
- `requiredExtent` `"3840x2160"` → `"2560x1440"`
- `requiredPages` `32768` → `미지정`
- `scale` `null` → `0.6666666666666666`
- `titleScale` `"1/1"` → `"default"`
- `tracePreset` `미지정` → `"gpu-groups"`

### 이 차수에 배치한 실험 도구

- [lmb-dred49.mjs](../../goal-road/lmb-dred49.mjs)
- [lmb-dred49.test.mjs](../../goal-road/lmb-dred49.test.mjs)
- [lmb-gap-copies.mjs](../../goal-road/lmb-gap-copies.mjs)
- [lmb-gap-copies.test.mjs](../../goal-road/lmb-gap-copies.test.mjs)
- [lmb-gap49-review.mjs](../../goal-road/lmb-gap49-review.mjs)
- [lmb-gap49-review.test.mjs](../../goal-road/lmb-gap49-review.test.mjs)
- [lmb-heap-gap49-route.test.mjs](../../goal-road/lmb-heap-gap49-route.test.mjs)
- [lmb-incident49.mjs](../../goal-road/lmb-incident49.mjs)
- [lmb-incident49.test.mjs](../../goal-road/lmb-incident49.test.mjs)
- [scale-heap.mjs](../../goal-road/scale-heap.mjs)
