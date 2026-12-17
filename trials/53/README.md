# 53차 · 4 MiB RT 힙의 세대별 회수 기록 추가

같은 힙 주소를 재사용해도 각 세대에서 보관과 반환이 언제 결정됐는지 구별할 수 있도록 진단을 추가했습니다. 기존 반환 정책은 유지합니다.

`JJAM_TILE_LOG=1`을 지정하면 처음 1,024개 이벤트를 기록합니다. 작성 중인 항목과 용량을 초과한 항목을 따로 집계합니다. DRED가 지목한 고정 힙의 세대를 우선 출력합니다. CPU가 마지막 참조를 놓았다는 기록만으로 GPU의 사용 종료 시점을 알 수는 없습니다.

## 검증 범위

- RX 9070 XT에서 매번 실제 힙 50개와 조각 1,700개를 할당했습니다. 프레임, 제출 번호, 메모리 여유는 시험에서 지정했습니다.
- 정상, 비활성, 메모리 압박, 예산 정보 만료의 네 조건에서 모두 기록이 일치했습니다. 총 196개 세대와 이벤트 440개를 대조했습니다.
- 반환 지연을 끈 경우와 켠 경우 각각 Rust 검사 178개가 통과했고 8개는 기본 제외됐습니다. 실제 게임과 장치 손실 상황은 검증하지 않았습니다.

[판독기](../../goal-road/lmb-ledger53.mjs)의 합성 시험은 저장소 루트에서 `node --test goal-road/lmb-ledger53.test.mjs`로 실행합니다.

## 복원과 출처

[기준 소스와 기여자](../../README.md#sources-and-credits) · [검증 수치](result.json)

이 차수의 커밋에서 `node tools/verify.mjs ../vodka.git`로 복원 결과를 확인합니다. 전체 소스 SHA-256은 `0201de6079536f1895f6093c4477c24d52e56797fdf582a0cae4f59b88191c09`입니다.

- [crates/larp-gpu/src/heaps.rs](../../engine/crates/larp-gpu/src/heaps.rs)
- [crates/larp-gpu/src/heaps/ledger.rs](../../engine/crates/larp-gpu/src/heaps/ledger.rs)
- [crates/larp-gpu/src/heaps/release_delay.rs](../../engine/crates/larp-gpu/src/heaps/release_delay.rs)
- [crates/larp-gpu/src/host.rs](../../engine/crates/larp-gpu/src/host.rs)
- [crates/larp-gpu/src/tile_log.rs](../../engine/crates/larp-gpu/src/tile_log.rs)
