# 46차 · RT 재빌드용 임시 버퍼 부족 시 별도 공간 확보

**측정**

기존 임시 공간이 부족했던 46건 모두 별도 버퍼로 재빌드 명령을 기록했다. 평균 34.855 FPS와 하위 1% 32.680 FPS를 기록했으며 명령 기록만으로 GPU 실행 결과를 확인할 수는 없다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.020초 | 2092 | 34.855 | 32.680 | 30.098 | 32.357 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[46/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `c84fdb8b117c170f48e986acd015ca84fd74331a0aa89e3bad30af29587b6c1b`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/rt.rs`

### 이전 실행 설정과의 차이

- `JJAM_RT_REFIT_SCRATCH` `미지정` → `"1"`

### 이 차수에 배치한 실험 도구

- [bogdy-drift.mjs](../../goal-road/bogdy-drift.mjs)
- [bogdy-drift.test.mjs](../../goal-road/bogdy-drift.test.mjs)
- [bogdy-return.mjs](../../goal-road/bogdy-return.mjs)
- [bogdy-return.test.mjs](../../goal-road/bogdy-return.test.mjs)
- [lmb-refit-route46.test.mjs](../../goal-road/lmb-refit-route46.test.mjs)
- [lmb-refit46.mjs](../../goal-road/lmb-refit46.mjs)
- [lmb-refit46.test.mjs](../../goal-road/lmb-refit46.test.mjs)
