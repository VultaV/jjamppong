# 57차 · 태양광 타일 셰이더 두 개의 바인딩 처리 수정

물가의 계단 모양 검은 영역과 관련해 [ripsnortntear의 PR #2571](https://github.com/skuza-oss/vodka/pull/2571)과 [VODKA v0.7.6의 구현](https://github.com/skuza-oss/vodka/blob/0f331e0875b1fec4acfb663a098a4d4bd7bc0fdc/crates/larp-gpu/src/pipeline/host.rs)을 참고해 [55차 파이프라인](../55/)에 반영했습니다.

단일 컴퓨트 셰이더 `2f03a2df10503cef`와 `9991e29feaa26e3e`에 한해 바인딩을 루트 매개변수로 승격하지 않습니다. 레이아웃과 파이프라인을 만들기 전에 같은 번역 경로를 선택합니다. 다른 셰이더의 기본 설정과 타일 패킹 옵션은 유지했습니다. 각 대상에서 처음 생성된 파이프라인의 상태와 승격된 항목 수를 한 번씩 기록합니다.

## 검증 범위

- GPU 라이브러리에서 `cargo test --locked --offline -p larp-gpu --lib -- --test-threads=4`를 실행했습니다. 1,073개 검사가 통과했고 기본 제외는 42개였습니다. 이 수치에 두 셰이더의 선택과 다른 프로그램, 그래픽 단계, 비어 있는 구성 및 다중 단계 제외를 확인하는 새 검사 3개가 들어 있습니다.
- RX 9070 XT에서 58차 시작 로그를 확인했습니다. 두 파이프라인 모두 `lean=true`, `promoted=0`으로 생성됐습니다. 이 결과만으로 화면의 검은 블록 해소나 성능 개선을 판단할 수 없습니다.
- [로그 판독기](../../goal-road/lmb-sun57-plans.mjs)의 합성 시험은 `node --test goal-road/lmb-sun57-plans.test.mjs`로 실행합니다.

[변경 파일](../../engine/crates/larp-gpu/src/pipeline/host.rs) · [검증 수치](result.json) · [출처와 복원 안내](../../README.md)

전체 소스 SHA-256은 `d11b1b35e03dd5eb849ca0cdbc24e25985350255fae7064f5e240a3edbc4ad36`입니다.
