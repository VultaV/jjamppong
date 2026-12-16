# 37차 · 그림자 마스크 처리 시간 비교

**측정**

그림자 마스크 처리 시간은 29차보다 19.9% 짧았다. 전체 평균과 하위 1%는 기존 변동 범위 안에 있었고 시점과 조명 차이로 화질 동등성은 확인하지 못했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.018초 | 2131 | 35.506 | 32.914 | 29.930 | 31.483 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[37/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/host.rs`
- `crates/larp-gpu/src/list.rs` · 원본 사용
- `crates/larp-gpu/src/list/c56obs.rs` · 제외
- `crates/larp-gpu/src/list/thin.rs`
- `crates/larp-gpu/src/water_interval.rs`

### 이전 실행 설정과의 차이

- `maskCut` `미지정` → `"13af09dbfaabc8c331c3a9a3441728e8d2be33ec101699d0a6544604d9754e19"`

### 이 차수에 배치한 실험 도구

- [lmb-lab-audit.mjs](../../goal-road/lmb-lab-audit.mjs)
- [lmb-lab-audit.test.mjs](../../goal-road/lmb-lab-audit.test.mjs)
- [lmb-mask-arm.mjs](../../goal-road/lmb-mask-arm.mjs)
- [lmb-mask-compare.mjs](../../goal-road/lmb-mask-compare.mjs)
- [lmb-mask-compare.test.mjs](../../goal-road/lmb-mask-compare.test.mjs)
- [lmb-mask-cost.mjs](../../goal-road/lmb-mask-cost.mjs)
- [lmb-mask-cost.test.mjs](../../goal-road/lmb-mask-cost.test.mjs)
- [lmb-mask-cut.mjs](../../goal-road/lmb-mask-cut.mjs)
- [lmb-mask-cut.test.mjs](../../goal-road/lmb-mask-cut.test.mjs)
- [lmb-mask-history.mjs](../../goal-road/lmb-mask-history.mjs)
- [lmb-mask-pack.mjs](../../goal-road/lmb-mask-pack.mjs)
- [lmb-mask-pack.test.mjs](../../goal-road/lmb-mask-pack.test.mjs)
- [lmb-mask-probe.cpp](../../goal-road/lmb-mask-probe.cpp)
- [lmb-mask-probe.mjs](../../goal-road/lmb-mask-probe.mjs)
- [lmb-mask-probe.test.mjs](../../goal-road/lmb-mask-probe.test.mjs)
- [lmb-mask-review.mjs](../../goal-road/lmb-mask-review.mjs)
- [lmb-mask-review.test.mjs](../../goal-road/lmb-mask-review.test.mjs)
- [lmb-mask-view.mjs](../../goal-road/lmb-mask-view.mjs)
- [lmb-mask-view.test.mjs](../../goal-road/lmb-mask-view.test.mjs)
