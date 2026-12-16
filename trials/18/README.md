# 18차 · 버퍼 복사 동기화 변경 비교

**측정**

FSR Quality에서 평균 37.078 FPS와 하위 1% 34.204 FPS를 기록했다. 17차 대비 성능 이득을 확인하지 못해 시험용으로 유지했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 60.009초 | 2225 | 37.078 | 34.204 | 28.631 | 31.408 |

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[18/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `aac2120120d32e1e3fd25480cc3097201c0cc3cbe0fa87f4908fd624d6e9261a`입니다.

### 직전 차수에서 달라진 소스

- `crates/larp-gpu/src/barriers.rs`
- `crates/larp-gpu/src/host.rs`
- `crates/larp-gpu/src/host/wait_test_support.rs`

### 이전 실행 설정과의 차이

- `cardSnapshot` `미지정` → `true`

### 이 차수에 배치한 실험 도구

- [lmb-copy-probe.rs](../../goal-road/lmb-copy-probe.rs)
- [lmb-snapshot-kernel.rs](../../goal-road/lmb-snapshot-kernel.rs)
- [lmb-snapshot-pair.mjs](../../goal-road/lmb-snapshot-pair.mjs)
- [lmb-snapshot.mjs](../../goal-road/lmb-snapshot.mjs)
- [lmb-snapshot.rs](../../goal-road/lmb-snapshot.rs)
- [lmb-snapshot.test.mjs](../../goal-road/lmb-snapshot.test.mjs)
