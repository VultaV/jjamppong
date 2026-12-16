# 12차 · 실시간 분할 시험 중 GPU 장치 손실 기록

**GPU 장치 손실**

PLAYER 진행 후 GPU 장치 손실로 시험을 중단했다. 마지막 완료 보고까지 분할 횟수는 0이었고 이후 분할 여부는 확인되지 않아 실시간 분할을 차단했다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[12/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `5c1bfcd7f2e0b018fe6a5b9e7484a1c66161dc97a71449110f2a893f03aba7c5`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `LARP_SEND_AS_PREPARED` `"report"` → `"1"`
- `submissionSplit` `미지정` → `2`
- `tracePreset` `"submission-plan"` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-compare-logs.mjs](../../goal-road/lmb-compare-logs.mjs)
- [pilot-final.test.mjs](../../goal-road/pilot-final.test.mjs)
- [pilot-incident.mjs](../../goal-road/pilot-incident.mjs)
- [pilot-quality.test.mjs](../../goal-road/pilot-quality.test.mjs)
- [pilot-submit.mjs](../../goal-road/pilot-submit.mjs)
