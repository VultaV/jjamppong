# 25차 · 간접광 계산에서 이웃 값 재사용 시험

**측정**

평균 35.391 FPS와 하위 1% 32.809 FPS를 기록했다. 변경한 두 단계의 합산 시간이 세 기준 시험보다 길어 시험용으로 남겼다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.014초 | 2124 | 35.391 | 32.809 | 30.152 | 31.257 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[25/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-shader/src/emit/bitcode/opt.rs` · 원본 사용
- `crates/larp-shader/src/emit/by_hash.rs`
- `crates/larp-shader/src/emit/lower.rs`

### 이전 실행 설정과의 차이

- `JJAM_LMB_ZERO_PRODUCT` `"1"` → `미지정`
- `quadReuse` `미지정` → `"7f4c523522bcfae4242e243e6a51f007948eb1f23521a200c611060dd0dbf096"`

### 이 차수에 배치한 실험 도구

- [lmb-quad-pack.mjs](../../goal-road/lmb-quad-pack.mjs)
- [lmb-quad-pack.test.mjs](../../goal-road/lmb-quad-pack.test.mjs)
- [lmb-quad-review.mjs](../../goal-road/lmb-quad-review.mjs)
- [remat-cache.mjs](../../goal-road/remat-cache.mjs)
