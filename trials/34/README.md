# 34차 · 공유 힙 적용 후 긴 프레임이 이어져 시험 중단

**중단**

대기 해제 후 관측한 연속 305프레임이 모두 100ms를 넘겼다. 1분 측정을 마치지 못해 성능 비교에서 제외하고 해당 조합의 재사용을 차단했다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[34/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `placedPool` `미지정` → `true`
- `waveShadow` `"f3cd6d98a3f6a19145c88b9c364c40a33cd0fde06abd0dcdf065d7496da90c49"` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-pool-arm.mjs](../../goal-road/lmb-pool-arm.mjs)
- [lmb-pool-arm.test.mjs](../../goal-road/lmb-pool-arm.test.mjs)
- [lmb-pool-review.mjs](../../goal-road/lmb-pool-review.mjs)
- [lmb-pool-review.test.mjs](../../goal-road/lmb-pool-review.test.mjs)
