# 20차 · 업로드 버퍼 참조 축소 시험 중단

**시간 초과**

같은 버퍼의 연속 중복 참조를 줄인 사본에서 월드 진입 전 GPU 대기가 30초를 넘겼다. 장치 제거 사유와 페이지 폴트 기록이 없어 원인을 확정하지 않았다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[20/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `fbb771f3a5b16178e7c7ef51201cda11c9fddfb025041f00a2105fd29aaf3f7a`입니다.

### 직전 차수에서 달라진 소스

- `apps/larp/src/hooks.rs`
- `apps/larp/src/run.rs` · 원본 사용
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
- `retainUploads` `미지정` → `true`
- `scale` `null` → `0.6666666666666666`
- `titleScale` `"1/1"` → `"default"`

### 이 차수에 배치한 실험 도구

- [lmb-relay-event.rs](../../goal-road/lmb-relay-event.rs)
- [lmb-relay-review.mjs](../../goal-road/lmb-relay-review.mjs)
- [lmb-relay-review.test.mjs](../../goal-road/lmb-relay-review.test.mjs)
- [lmb-relay.mjs](../../goal-road/lmb-relay.mjs)
- [lmb-relay.test.mjs](../../goal-road/lmb-relay.test.mjs)
- [lmb-retain-control.test.mjs](../../goal-road/lmb-retain-control.test.mjs)
- [lmb-retain-stats.mjs](../../goal-road/lmb-retain-stats.mjs)
- [lmb-retain.mjs](../../goal-road/lmb-retain.mjs)
- [lmb-retain.rs](../../goal-road/lmb-retain.rs)
- [lmb-retain.test.mjs](../../goal-road/lmb-retain.test.mjs)
- [lmb-stall-symbols.py](../../goal-road/lmb-stall-symbols.py)
