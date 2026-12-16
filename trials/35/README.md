# 35차 · 그림자 셰이더의 읽기 주소 계산 변경

**측정**

29차 대비 평균은 0.211 FPS 높았고 하위 1%는 0.175 FPS 낮았다. 장면의 기하와 조명 비교도 통과하지 못해 기본 설정을 유지했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.027초 | 2129 | 35.467 | 32.924 | 30.056 | 31.178 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[35/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `boundedShift` `미지정` → `"cff43c0c37536c2b5cfef60009173c26cd727bcdc3756c11ad5d42066cae7453"`
- `placedPool` `true` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-bounded-shift.mjs](../../goal-road/lmb-bounded-shift.mjs)
- [lmb-bounded-shift.test.mjs](../../goal-road/lmb-bounded-shift.test.mjs)
- [lmb-shift-arm.mjs](../../goal-road/lmb-shift-arm.mjs)
- [lmb-shift-pack.mjs](../../goal-road/lmb-shift-pack.mjs)
- [lmb-shift-pack.test.mjs](../../goal-road/lmb-shift-pack.test.mjs)
- [lmb-shift-review.mjs](../../goal-road/lmb-shift-review.mjs)
- [lmb-shift-review.test.mjs](../../goal-road/lmb-shift-review.test.mjs)
