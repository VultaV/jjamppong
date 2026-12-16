# 09차 · GPU와 명령 제출 시간 계측

**측정**

비교 구간 안에 들어온 900프레임에서 그래픽 큐는 프레임당 평균 25.886ms를 사용했다. RT 구조 생성 시간만으로 전체 RT 비용을 산출할 수 없다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 30.023초 | 1066 | 35.506 | 31.241 | 30.022 | 42.408 |

조작 후 첫 2초를 제외한 정차 구간입니다. 자동 캡처 비용이 포함됩니다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[09/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `5c1bfcd7f2e0b018fe6a5b9e7484a1c66161dc97a71449110f2a893f03aba7c5`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `LARP_CARD_TIMES` `"0"` → `"1"`
- `cardTimes` `false` → `true`
- `fsrTimes` `false` → `true`
- `rtBuildFlags` `"title"` → `미지정`
- `thinTraceMs` `0` → `5`
- `tracePreset` `미지정` → `"card-lists"`

### 이 차수에 배치한 실험 도구

- [card-times.mjs](../../goal-road/card-times.mjs)
- [pilot-latency.mjs](../../goal-road/pilot-latency.mjs)
- [pilot-latency.test.mjs](../../goal-road/pilot-latency.test.mjs)
