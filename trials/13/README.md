# 13차 · FSR Quality 시험 사본 준비

**실행 보류**

시험 사본과 예열 기록을 준비했다. 게임을 실행하지 않아 성능 측정값은 없다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[13/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `d908ff755ce53ac1dadaff46db851f458beffe68bffc081c9811d46af553e263`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/capture.rs`
- `crates/larp-gpu/src/heaps.rs`
- `crates/larp-gpu/src/host.rs`
- `crates/larp-gpu/src/host/sendprep.rs`
- `crates/larp-gpu/src/lib.rs`
- `crates/larp-gpu/src/rt.rs`
- `crates/larp-gpu/src/sparse.rs`
- `crates/larp-gpu/src/tile_log.rs`
- `crates/larp-hle/src/modules/gameinput/bench.rs`

### 이전 실행 설정과의 차이

- `LARP_SEND_AS_PREPARED` `"1"` → `미지정`
- `LARP_SEND_AS_PREPARED_PARTS` `"2"` → `미지정`
- `minuteProtocol` `미지정` → `1`
- `submissionSplit` `2` → `미지정`
- `tileLog` `미지정` → `true`

### 이 차수에 배치한 실험 도구

- [pilot-minute-review.mjs](../../goal-road/pilot-minute-review.mjs)
- [pilot-minute.mjs](../../goal-road/pilot-minute.mjs)
- [pilot-minute.rs](../../goal-road/pilot-minute.rs)
- [pilot-minute.test.mjs](../../goal-road/pilot-minute.test.mjs)
- [pilot-ranges.mjs](../../goal-road/pilot-ranges.mjs)
- [pilot-tile-log.mjs](../../goal-road/pilot-tile-log.mjs)
- [pilot-tiles.mjs](../../goal-road/pilot-tiles.mjs)
- [pilot-tiles.rs](../../goal-road/pilot-tiles.rs)
- [pilot-tiles.test.mjs](../../goal-road/pilot-tiles.test.mjs)
