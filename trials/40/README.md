# 40차 · 로딩 중 그래픽 큐의 최초 미완료 신호 추적

**시간 초과**

그래픽 큐에서 신호 3478을 기다리다 30초 제한을 넘겼다. 필요한 복사 작업은 완료됐고 해당 큐의 상주 대기는 없었으나 정지 원인은 확인하지 못했다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[40/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `3c92bd03aba0f185db3fd993d0339fff4b0e203b9355506750134e9acc024c7f`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/host.rs`
- `crates/larp-gpu/src/host/flight40.rs`
- `crates/larp-gpu/src/residency.rs`

### 이전 실행 설정과의 차이

시험 식별자 외에 기록된 설정은 동일합니다.

### 이 차수에 배치한 실험 도구

- [lmb-alignment40.mjs](../../goal-road/lmb-alignment40.mjs)
- [lmb-alignment40.test.mjs](../../goal-road/lmb-alignment40.test.mjs)
- [lmb-cap-stage.mjs](../../goal-road/lmb-cap-stage.mjs)
- [lmb-flight40-events.mjs](../../goal-road/lmb-flight40-events.mjs)
- [lmb-flight40-events.test.mjs](../../goal-road/lmb-flight40-events.test.mjs)
- [lmb-flight40-review.mjs](../../goal-road/lmb-flight40-review.mjs)
- [lmb-flight40-review.test.mjs](../../goal-road/lmb-flight40-review.test.mjs)
- [lmb-flight40.mjs](../../goal-road/lmb-flight40.mjs)
- [lmb-flight40.rs](../../goal-road/lmb-flight40.rs)
- [lmb-flight40.test.mjs](../../goal-road/lmb-flight40.test.mjs)
- [lmb-local-cap.mjs](../../goal-road/lmb-local-cap.mjs)
- [lmb-local-cap.test.mjs](../../goal-road/lmb-local-cap.test.mjs)
- [lmb-page40.mjs](../../goal-road/lmb-page40.mjs)
- [lmb-page40.rs](../../goal-road/lmb-page40.rs)
- [lmb-page40.test.mjs](../../goal-road/lmb-page40.test.mjs)
- [lmb-present-kind.mjs](../../goal-road/lmb-present-kind.mjs)
- [lmb-present-kind.test.mjs](../../goal-road/lmb-present-kind.test.mjs)
- [lmb-stall-timeline.mjs](../../goal-road/lmb-stall-timeline.mjs)
- [lmb-stall-timeline.test.mjs](../../goal-road/lmb-stall-timeline.test.mjs)
