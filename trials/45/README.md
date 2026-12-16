# 45차 · RT 가속 구조 갱신 조건과 명령 누락 점검

**측정**

갱신 조건을 검사하고 명령을 기록하지 못하면 쓰기 예약을 반환하도록 했다. 임시 공간 관련 누락 41건을 관측했으나 공간 부족과 소유권 및 정렬 문제는 구분하지 못했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.020초 | 2096 | 34.922 | 32.788 | 30.139 | 31.873 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[45/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `a1c092269cd252e4e30b09cf5f7a245fd40d292674e22a7abd6d646927d4997f`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/list.rs`
- `crates/larp-gpu/src/rt.rs`

### 이전 실행 설정과의 차이

- `JJAM_RT_REFIT_READY` `미지정` → `"1"`

### 이 차수에 배치한 실험 도구

- [lmb-refit-review.mjs](../../goal-road/lmb-refit-review.mjs)
- [lmb-refit45.mjs](../../goal-road/lmb-refit45.mjs)
- [lmb-refit45.test.mjs](../../goal-road/lmb-refit45.test.mjs)
