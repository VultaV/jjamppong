# 21차 · FSR Quality에서 GPU 작업별 비용 측정

**측정**

17차의 RT 참조 보호를 유지하고 릴레이 지연과 GPU 시간을 계측했다. 1분 정차 구간은 평균 35.711 FPS와 하위 1% 33.602 FPS였다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.009초 | 2143 | 35.711 | 33.602 | 29.359 | 30.975 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[21/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `b1d18ab5f51344e6dcd6f4efce559e3514fcbcb55b34a4e431876d7c0c997dbd`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/cardzones.rs`
- `crates/larp-gpu/src/host.rs`
- `crates/larp-gpu/src/host/cardwait.rs`

### 이전 실행 설정과의 차이

- `JJAM_GPU_SUMS` `미지정` → `"1"`
- `LARP_CARD_TIMES` `"0"` → `"1"`
- `cardTimes` `false` → `true`
- `fsrTimes` `false` → `true`
- `retainUploads` `true` → `미지정`
- `tracePreset` `미지정` → `"gpu-groups"`

### 이 차수에 배치한 실험 도구

- [lmb-gpu-review.mjs](../../goal-road/lmb-gpu-review.mjs)
- [lmb-gpu-review.test.mjs](../../goal-road/lmb-gpu-review.test.mjs)
- [lmb-gpu-sums.mjs](../../goal-road/lmb-gpu-sums.mjs)
- [lmb-gpu-sums.test.mjs](../../goal-road/lmb-gpu-sums.test.mjs)
- [lmb-pass-labels.json](../../goal-road/lmb-pass-labels.json)
- [lmb-profile-control.test.mjs](../../goal-road/lmb-profile-control.test.mjs)
