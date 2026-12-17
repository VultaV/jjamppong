# 55차 · RT 타일 매핑 해제 대기열을 고정 힙 16개로 제한

타일이 여러 힙에 흩어지면 대기 중인 바이트 합계만으로는 반환이 늦어질 수 있는 힙 수를 알 수 없습니다. 54차에서 시험한 매핑 해제 지연에 힙 세대별 개수 제한을 추가해 함께 반영했습니다.

`JJAM_RT_MAPPED_HOLD=1`로 켤 수 있으며 기본값은 꺼짐입니다. 지오메트리를 제외한 유휴 RT 타일만 대상으로 합니다. 대기열에는 최대 256개 항목, 타일 합계 64 MiB, 서로 다른 4 MiB 힙 16개까지 허용합니다. 전체 VRAM 사용량과 분리된 힙의 보관량은 별도입니다. 해제 직전 소유권과 재사용 여부를 다시 확인합니다.

## 검증 범위

- RX 9070 XT에서 D3D12 시험 11건이 통과했습니다. 입력을 통제한 7건에서 후보 41개 중 40개가 대기했습니다. 이 중 36개는 CPU에서 NULL 매핑 대상으로 분류됐고 4개는 재검사에서 취소됐습니다. 대조 시험은 4건입니다.
- 조각화 시험에서 힙 17개에 걸쳐 조각 1,088개를 할당했습니다. 힙마다 64 KiB 조각 하나씩을 만료시키자 16개만 대기하고 1개는 기존 경로로 처리됐습니다. 대기열이 비었을 때 활성 조각 1,071개가 유지됐습니다.
- 옵션을 끈 경우와 켠 경우 각각 Rust 검사 184개가 통과했고 8개는 기본 제외됐습니다. 실제 게임 성능과 장치 손실 개선 여부는 미확인입니다.

[통계 판독기](../../goal-road/lmb-mapped55-counts.mjs)의 합성 시험은 저장소 루트에서 `node --test goal-road/lmb-mapped55-counts.test.mjs`로 실행합니다.

## 복원과 출처

[기준 소스와 기여자](../../README.md#sources-and-credits) · [검증 수치](result.json)

이 차수의 커밋에서 `node tools/verify.mjs ../vodka.git`로 복원 결과를 확인합니다. 전체 소스 SHA-256은 `3c78d06e597c8d12e089ed71282b9908cfeb5733a98922bfe46d3273f77f54f7`입니다.

- [crates/larp-gpu/src/heaps.rs](../../engine/crates/larp-gpu/src/heaps.rs)
- [crates/larp-gpu/src/host.rs](../../engine/crates/larp-gpu/src/host.rs)
- [crates/larp-gpu/src/host/wait_test_support.rs](../../engine/crates/larp-gpu/src/host/wait_test_support.rs)
- [crates/larp-gpu/src/mapped_hold.rs](../../engine/crates/larp-gpu/src/mapped_hold.rs)
- [crates/larp-gpu/src/sparse.rs](../../engine/crates/larp-gpu/src/sparse.rs)
