# 10차 · 파이프라인 사용 이력을 예열에 반영

**측정**

8차 사용 이력 1,235개를 추가했다. 7차보다 가장 긴 진입 경고가 110.4ms 짧아졌지만 준비 시간은 3.354초 늘어 기본 설정을 유지했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 30.016초 | 1108 | 36.913 | 34.898 | 28.322 | 29.215 |

조작 후 첫 2초를 제외한 정차 구간입니다. 자동 캡처 비용이 포함됩니다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[10/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `5c1bfcd7f2e0b018fe6a5b9e7484a1c66161dc97a71449110f2a893f03aba7c5`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `LARP_CARD_TIMES` `"1"` → `"0"`
- `cardTimes` `true` → `false`
- `drawnReceipt` `미지정` → `"72c708deeae53f751b000480dbd4d8fc6d5a692960f4ea7e8e1bd15b2ceda75d"`
- `fsrTimes` `true` → `false`
- `thinTraceMs` `5` → `0`
- `tracePreset` `"card-lists"` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-drawn.mjs](../../goal-road/lmb-drawn.mjs)
- [lmb-drawn.test.mjs](../../goal-road/lmb-drawn.test.mjs)
- [pilot-state.mjs](../../goal-road/pilot-state.mjs)
- [pilot-state.test.mjs](../../goal-road/pilot-state.test.mjs)
