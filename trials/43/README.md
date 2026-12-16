# 43차 · 반사 품질을 High로 올려 비용 측정

**측정**

평균 35.28 FPS와 하위 1% 32.68 FPS를 기록했다. 42차와 한 번씩 비교한 결과로 수면의 검은 블록이 줄었는지 판정하지 않았다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.012초 | 2117 | 35.276 | 32.675 | 30.096 | 32.371 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[43/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `f53c67d60439de3c5d9fa6182d84be6754c6d5cb6de070b14e3fbdc961b0b3b3`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

시험 식별자 외에 기록된 설정은 동일합니다.

### 이 차수에 배치한 실험 도구

- [lmb-43-frames.mjs](../../goal-road/lmb-43-frames.mjs)
- [lmb-43-frames.test.mjs](../../goal-road/lmb-43-frames.test.mjs)
- [lmb-reflection-review.mjs](../../goal-road/lmb-reflection-review.mjs)
- [lmb-reflection-review.test.mjs](../../goal-road/lmb-reflection-review.test.mjs)
- [lmb-reflection43.mjs](../../goal-road/lmb-reflection43.mjs)
