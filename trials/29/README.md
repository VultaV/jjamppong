# 29차 · 기본 복사 방식의 대조군 측정

**측정**

28차와 같은 드라이브에서 복사 옵션만 기본값으로 되돌려 평균 35.256 FPS와 하위 1% 33.099 FPS를 기록했다. 묶음 복사를 채택하지 않았다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.018초 | 2116 | 35.256 | 33.099 | 29.767 | 30.984 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[29/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `heapScatter` `true` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-scatter-scene.mjs](../../goal-road/lmb-scatter-scene.mjs)
- [lmb-scatter-windows.mjs](../../goal-road/lmb-scatter-windows.mjs)
- [lmb-scatter-windows.test.mjs](../../goal-road/lmb-scatter-windows.test.mjs)
- [remat-scene.cjs](../../goal-road/remat-scene.cjs)
- [scale-detail.cjs](../../goal-road/scale-detail.cjs)
