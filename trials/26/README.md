# 26차 · 그림자 후처리 계산 공유 시험

**측정**

평균 35.482 FPS와 하위 1% 33.198 FPS를 기록했다. 변경한 단계의 실행 시간이 원본의 변동 범위 안에 있어 성능 향상을 확인하지 못했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.003초 | 2129 | 35.482 | 33.198 | 29.872 | 30.767 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[26/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `quadReuse` `"7f4c523522bcfae4242e243e6a51f007948eb1f23521a200c611060dd0dbf096"` → `미지정`
- `sharedHit` `미지정` → `"a1b59219f4ada89000e6d6f20e24b725d1c856323e0d9749ba68e912e5351b5e"`

### 이 차수에 배치한 실험 도구

- [lmb-hit-compile.mjs](../../goal-road/lmb-hit-compile.mjs)
- [lmb-hit-driver.mjs](../../goal-road/lmb-hit-driver.mjs)
- [lmb-hit-pack.mjs](../../goal-road/lmb-hit-pack.mjs)
- [lmb-hit-pack.test.mjs](../../goal-road/lmb-hit-pack.test.mjs)
- [lmb-hit-share.mjs](../../goal-road/lmb-hit-share.mjs)
- [lmb-hit-share.test.mjs](../../goal-road/lmb-hit-share.test.mjs)
- [lmb-pairs-window.mjs](../../goal-road/lmb-pairs-window.mjs)
- [lmb-pairs-window.test.mjs](../../goal-road/lmb-pairs-window.test.mjs)
- [rdna-analyze.cpp](../../goal-road/rdna-analyze.cpp)
- [rdna.mjs](../../goal-road/rdna.mjs)
- [remat-ir.mjs](../../goal-road/remat-ir.mjs)
