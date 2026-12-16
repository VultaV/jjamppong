# 28차 · 작은 버퍼 복사를 컴퓨트 셰이더로 묶어 측정

**측정**

FSR Quality에서 평균 34.731 FPS와 하위 1% 31.422 FPS를 기록했다. 정차 구간에서 두 지표 모두 같은 드라이브의 기본 복사 시험보다 낮았다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.004초 | 2084 | 34.731 | 31.422 | 31.191 | 33.129 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[28/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `heapScatter` `미지정` → `true`
- `sharedHit` `"a1b59219f4ada89000e6d6f20e24b725d1c856323e0d9749ba68e912e5351b5e"` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-28-arm.mjs](../../goal-road/lmb-28-arm.mjs)
- [lmb-28-arm.test.mjs](../../goal-road/lmb-28-arm.test.mjs)
- [lmb-scatter-review.mjs](../../goal-road/lmb-scatter-review.mjs)
- [lmb-scatter-review.test.mjs](../../goal-road/lmb-scatter-review.test.mjs)
