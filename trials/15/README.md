# 15차 · 잠금 분산 시험 중 GPU 장치 손실 기록

**GPU 장치 손실**

잠금 매핑을 16,384개로 설정한 시험에서 PLAYER 진행 뒤 GPU 장치가 응답을 멈췄다. 원인이 확인되지 않아 실험용 잠금 매핑을 차단했다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[15/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `422280e335c22201f0a4350924602443f28a22bd43bddbb60999c473ac9f1f9f`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `hostMap` `"base"` → `"mix16"`

### 이 차수에 배치한 실험 도구

- [lmb-pace-audit.mjs](../../goal-road/lmb-pace-audit.mjs)
- [lmb-pace-audit.test.mjs](../../goal-road/lmb-pace-audit.test.mjs)
- [lmb-trial-evidence.mjs](../../goal-road/lmb-trial-evidence.mjs)
