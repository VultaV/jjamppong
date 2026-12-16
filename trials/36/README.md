# 36차 · 그래픽 큐의 연속 버퍼 복사 횟수 계측

**측정**

복사 동기화를 유지한 채 연속 호출을 집계해 평균 35.800 FPS와 하위 1% 33.429 FPS를 기록했다. 호출 순서만으로 자원 간 의존성이 없다고 판단할 수 없어 동기화 변경을 보류했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.028초 | 2149 | 35.800 | 33.429 | 29.419 | 30.600 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[36/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `95dbd29da5d8329d900b0539eae9ed11a5ea94852eba4471271ca24c075a9141`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/host.rs`
- `crates/larp-gpu/src/list.rs`
- `crates/larp-gpu/src/list/c56obs.rs`
- `crates/larp-gpu/src/list/thin.rs`
- `crates/larp-gpu/src/water_interval.rs`

### 이전 실행 설정과의 차이

- `boundedShift` `"cff43c0c37536c2b5cfef60009173c26cd727bcdc3756c11ad5d42066cae7453"` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-c56-probe.cpp](../../goal-road/lmb-c56-probe.cpp)
- [lmb-c56-review.mjs](../../goal-road/lmb-c56-review.mjs)
- [lmb-c56-review.test.mjs](../../goal-road/lmb-c56-review.test.mjs)
- [lmb-c56obs-review.mjs](../../goal-road/lmb-c56obs-review.mjs)
- [lmb-c56obs-review.test.mjs](../../goal-road/lmb-c56obs-review.test.mjs)
- [lmb-c56obs.mjs](../../goal-road/lmb-c56obs.mjs)
- [lmb-c56obs.rs](../../goal-road/lmb-c56obs.rs)
- [lmb-c56obs.test.mjs](../../goal-road/lmb-c56obs.test.mjs)
