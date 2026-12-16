# 22차 · 교체 셰이더의 상수 버퍼 선언 누락 확인

**교체 거부**

상수 버퍼 선언이 빠져 교체 셰이더 로드가 거부됐다. 원본 번역 코드로 실행돼 교체 효과 평가에서 제외했다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[22/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `zeroProduct` `미지정` → `"7cf98cc60871dfa89d7bdc323651dae173a7cc53d44cc31ac4bf88f278ffcef9"`

### 이 차수에 배치한 실험 도구

- [lmb-zero-control.test.mjs](../../goal-road/lmb-zero-control.test.mjs)
- [lmb-zero-emit.rs](../../goal-road/lmb-zero-emit.rs)
- [lmb-zero-pack.mjs](../../goal-road/lmb-zero-pack.mjs)
- [lmb-zero-pack.test.mjs](../../goal-road/lmb-zero-pack.test.mjs)
- [lmb-zero-probe.rs](../../goal-road/lmb-zero-probe.rs)
- [lmb-zero.mjs](../../goal-road/lmb-zero.mjs)
