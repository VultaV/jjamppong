# 44차 · 화질 설정 다섯 개를 높인 시험에서 GPU 오류 기록

**GPU 장치 손실**

반사와 전역 조명, 조명, BVH 및 방향광 화면 공간 그림자를 높인 사본에서 월드 로딩 중 GPU 페이지 폴트가 발생했다. 성능 비교에서 제외했고 원인을 특정하지 않았다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[44/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `f53c67d60439de3c5d9fa6182d84be6754c6d5cb6de070b14e3fbdc961b0b3b3`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

시험 식별자 외에 기록된 설정은 동일합니다.

### 이 차수에 배치한 실험 도구

- [bogdy-scene.mjs](../../goal-road/bogdy-scene.mjs)
- [bogdy-scene.test.mjs](../../goal-road/bogdy-scene.test.mjs)
- [lmb-heap44-probe.mjs](../../goal-road/lmb-heap44-probe.mjs)
- [lmb-heap44-probe.rs](../../goal-road/lmb-heap44-probe.rs)
- [lmb-heap44-probe.test.mjs](../../goal-road/lmb-heap44-probe.test.mjs)
- [lmb-incident44.mjs](../../goal-road/lmb-incident44.mjs)
- [lmb-incident44.test.mjs](../../goal-road/lmb-incident44.test.mjs)
- [lmb-proof44.mjs](../../goal-road/lmb-proof44.mjs)
- [lmb-quality44-review.mjs](../../goal-road/lmb-quality44-review.mjs)
- [lmb-quality44-review.test.mjs](../../goal-road/lmb-quality44-review.test.mjs)
- [lmb-quality44.mjs](../../goal-road/lmb-quality44.mjs)
- [lmb-refit44.mjs](../../goal-road/lmb-refit44.mjs)
- [lmb-refit44.test.mjs](../../goal-road/lmb-refit44.test.mjs)
- [lmb-rt-pool44.mjs](../../goal-road/lmb-rt-pool44.mjs)
- [lmb-rt-pool44.test.mjs](../../goal-road/lmb-rt-pool44.test.mjs)
