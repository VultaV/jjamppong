# 38차 · 두 그림자 셰이더의 재질 판정 변경

**측정**

게임에서 두 단계의 합산 시간은 29차의 0.689304ms에서 0.690124ms로 늘었다. 단독 검사에서 관측한 단축 효과를 실게임에서 확인하지 못했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.015초 | 2128 | 35.458 | 33.287 | 29.686 | 30.594 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[38/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `maskCut` `"13af09dbfaabc8c331c3a9a3441728e8d2be33ec101699d0a6544604d9754e19"` → `미지정`
- `materialLookup` `미지정` → `"100b838af253067f57525d7eb2d52c9099935c25f4ecd09f1bf8935742b7f483"`

### 이 차수에 배치한 실험 도구

- [lmb-camera-check.cjs](../../goal-road/lmb-camera-check.cjs)
- [lmb-camera-stages.mjs](../../goal-road/lmb-camera-stages.mjs)
- [lmb-camera-view.mjs](../../goal-road/lmb-camera-view.mjs)
- [lmb-material-arm.mjs](../../goal-road/lmb-material-arm.mjs)
- [lmb-material-compile.mjs](../../goal-road/lmb-material-compile.mjs)
- [lmb-material-pack.mjs](../../goal-road/lmb-material-pack.mjs)
- [lmb-material-pack.test.mjs](../../goal-road/lmb-material-pack.test.mjs)
- [lmb-material-probe.mjs](../../goal-road/lmb-material-probe.mjs)
- [lmb-material-proof.test.mjs](../../goal-road/lmb-material-proof.test.mjs)
- [lmb-material-review.mjs](../../goal-road/lmb-material-review.mjs)
- [lmb-material-review.test.mjs](../../goal-road/lmb-material-review.test.mjs)
- [lmb-material-shape.mjs](../../goal-road/lmb-material-shape.mjs)
- [lmb-material.mjs](../../goal-road/lmb-material.mjs)
- [lmb-material.test.mjs](../../goal-road/lmb-material.test.mjs)
- [lmb-preset-evidence.mjs](../../goal-road/lmb-preset-evidence.mjs)
- [lmb-preset-evidence.test.mjs](../../goal-road/lmb-preset-evidence.test.mjs)
