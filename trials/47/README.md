# 47차 · 상세 GPU 계측을 끄고 FSR Quality 재측정

**측정**

평균 36.655 FPS와 하위 1% 34.745 FPS를 기록했다. 46차보다 두 지표 모두 높았으나 구도 차이가 있어 계측 비용을 단정하지 않았다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.018초 | 2200 | 36.655 | 34.745 | 28.258 | 30.236 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[47/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `c84fdb8b117c170f48e986acd015ca84fd74331a0aa89e3bad30af29587b6c1b`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `JJAM_GPU_SUMS` `"1"` → `미지정`
- `LARP_CARD_TIMES` `"1"` → `"0"`
- `cardTimes` `true` → `false`
- `fsrTimes` `true` → `false`
- `tracePreset` `"gpu-groups"` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-47-frames.mjs](../../goal-road/lmb-47-frames.mjs)
- [lmb-47-frames.test.mjs](../../goal-road/lmb-47-frames.test.mjs)
- [lmb-unprofiled-route47.test.mjs](../../goal-road/lmb-unprofiled-route47.test.mjs)
- [lmb-unprofiled47-review.mjs](../../goal-road/lmb-unprofiled47-review.mjs)
- [lmb-unprofiled47-review.test.mjs](../../goal-road/lmb-unprofiled47-review.test.mjs)
