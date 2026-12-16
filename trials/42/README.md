# 42차 · 화면 버퍼 세 개로 FSR Quality 기준 측정

**측정**

자동 조작 일곱 단계와 1분 측정을 완료했다. 4K 출력에서 평균 35.641 FPS와 하위 1% 33.214 FPS를 기록했으며 로딩 정지 해결 여부는 미확인이다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.015초 | 2139 | 35.641 | 33.214 | 29.501 | 32.144 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[42/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `f53c67d60439de3c5d9fa6182d84be6754c6d5cb6de070b14e3fbdc961b0b3b3`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

시험 식별자 외에 기록된 설정은 동일합니다.

### 이 차수에 배치한 실험 도구

- [lmb-053-submit.mjs](../../goal-road/lmb-053-submit.mjs)
- [lmb-053-submit.test.mjs](../../goal-road/lmb-053-submit.test.mjs)
- [lmb-frames-dom.test.mjs](../../goal-road/lmb-frames-dom.test.mjs)
- [lmb-release-diff.ps1](../../goal-road/lmb-release-diff.ps1)
- [lmb-triple-order.mjs](../../goal-road/lmb-triple-order.mjs)
