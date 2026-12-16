# 02차 · 연출 시점에서 추가 입력 제한

**일부 확인**

PLAYER를 통과한 뒤 차량 옆 연출이 계속돼 자동 입력을 보류했다. 창에 보낸 이동 키의 수신 여부는 확인하지 못했다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[02/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `bdafd020ec5cbc8657648f1565b92aba630d7ef4df64ff94253a8b7ac66100f0`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-hle/src/modules/gameinput/bench.rs`
- `crates/larp-hle/src/vehicle.rs`

### 이전 실행 설정과의 차이

시험 식별자 외에 기록된 설정은 동일합니다.

### 이 차수에 배치한 실험 도구

- [lmb-wake.mjs](../../goal-road/lmb-wake.mjs)
- [water-wake.test.mjs](../../goal-road/water-wake.test.mjs)
