# 27차 · 셰이더 접근 순서 대조 후 실행 제외

**오프라인 검토**

셰이더 88개를 오프라인으로 대조했다. 루트 서명이 일치한 후보는 네 변경 모두 메모리 접근 순서가 달라 드라이버 재검사와 게임 실행을 생략했다.

26차의 기준 소스를 유지한 채 오프라인으로 검토했습니다. 별도 실행 설정은 없습니다.

[판정과 수치](result.json) · [이력과 출처](../../README.md)

## 소스 복원

`[27/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이 차수에 배치한 실험 도구

- [lmb-27-arm.mjs](../../goal-road/lmb-27-arm.mjs)
- [lmb-27-arm.test.mjs](../../goal-road/lmb-27-arm.test.mjs)
- [lmb-compute-priority.mjs](../../goal-road/lmb-compute-priority.mjs)
- [lmb-dx-layout.mjs](../../goal-road/lmb-dx-layout.mjs)
- [lmb-dx-layout.test.mjs](../../goal-road/lmb-dx-layout.test.mjs)
- [lmb-ir-audit.mjs](../../goal-road/lmb-ir-audit.mjs)
- [lmb-ir-order.mjs](../../goal-road/lmb-ir-order.mjs)
- [lmb-ir-pipe.mjs](../../goal-road/lmb-ir-pipe.mjs)
- [lmb-profile-sweep.mjs](../../goal-road/lmb-profile-sweep.mjs)
