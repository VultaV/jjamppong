# 24차 · 번역기에서 0 곱셈 보호를 선택 적용

**측정**

그림자와 필터 및 간접광 셰이더 8개를 대상으로 0 곱셈 보호를 요청했다. 실제 적용이 확인된 범위가 제한돼 색 깨짐 개선은 미확인이다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.007초 | 2135 | 35.579 | 33.176 | 29.668 | 31.397 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[24/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `088fd677ff291fc6bf2990840438181a4e46089ec5abb48b31ddff70f5049e53`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-shader/src/emit/bitcode/opt.rs`
- `crates/larp-shader/src/emit/by_hash.rs`
- `crates/larp-shader/src/emit/lower.rs`

### 이전 실행 설정과의 차이

- `JJAM_LMB_ZERO_PRODUCT` `미지정` → `"1"`
- `zeroProduct` `"34e2234600a123a055289bce4b27a72d8301a8af45326c28b2c882c74d3977fa"` → `미지정`

### 이 차수에 배치한 실험 도구

- [lmb-exact-cache.mjs](../../goal-road/lmb-exact-cache.mjs)
- [lmb-exact-control.test.mjs](../../goal-road/lmb-exact-control.test.mjs)
- [lmb-exact-review.mjs](../../goal-road/lmb-exact-review.mjs)
- [lmb-exact-review.test.mjs](../../goal-road/lmb-exact-review.test.mjs)
- [remat-proof.mjs](../../goal-road/remat-proof.mjs)
- [remat-proof.rs](../../goal-road/remat-proof.rs)
