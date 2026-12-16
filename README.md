# 짬뽕 · Jjamppong

RX 9070 XT에서 하드웨어 레이 트레이싱을 유지하고 프레임 생성을 끈 채 먼저 네이티브 4K 평균 30 FPS를 목표로 합니다. 다음은 FSR Quality를 사용한 4K 출력 평균 60 FPS입니다. 하위 1%의 잠정 기준은 각각 25 FPS와 50 FPS입니다. PS5 Pro와의 화질 비교와 PortWatch 100점은 별도로 검증할 목표입니다.

## 출처와 기여

짬뽕(Jjamppong)의 기준 소스는 **skuza와 기여자들의 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd)** (`eeb86ae`)입니다. 초기 로컬 AMD 실험은 [VODKA v0.7.1](https://github.com/skuza-oss/vodka/tree/0585b4086b34ce767e0e2e16274ddab240ceba9a)에서 시작했습니다.

VODKA의 직접 기반은 **CNF larp**이며, 원래 Xbox Series 호환 계층은 **Marvisak과 VIctory 기여자들**이 개발했습니다. XCL, Community Enhanced larp, Darner, OceanDrive, GIMZZY를 비롯한 프로젝트와 개인 기여자의 역할은 [VODKA 원문 크레딧](THIRD_PARTY/VODKA.md#license-and-credits)에 정리돼 있습니다. 기준 소스의 라이선스는 [GPL-3.0-or-later](LICENSE)이며, 제3자 코드에는 각 원본의 저작권 및 라이선스 표기가 적용됩니다.

### 짬뽕에서 이식하거나 시험한 변경

| 출처 | 적용 범위 |
|---|---|
| [LarpCity v1.4-rc.1](https://github.com/larpcity/larp/tree/5bbbfdb640449938b346cba9bf7888d7ef223085) · [Androtim/MiniXS `4265fff`](https://github.com/Androtim/MiniXS/tree/4265fff914e55765fe94ad411083e1b1c24d7990) | 초기 AMD 빌드에 각각 스트리밍 메모리 재시도 시 CPU 양보와 텍스처 전송용 임시 버퍼 재사용을 이식했습니다. |
| [Praisser/DarlingLucia `024d9ce`](https://github.com/Praisser/DarlingLucia/tree/024d9cefe72c51fb97ee0d363274728997a74a89) | RDNA 4에서 파이프라인 컴파일 작업자 수를 최대 4개로 제한하는 선택 옵션을 이식했습니다. |
| [VGLALALA/vodka-rdna v1.4.1-pre.2](https://github.com/VGLALALA/vodka-rdna/tree/20b03d55a2f4e34706585714f9836d8be279c4a4) · [Alekesiii/JLVI 0.6.0](https://github.com/Alekesiii/JLVI/tree/c2f6d7f993d16c9e18bbcb92e63d0f730fb021a2) | 각각 실행별 프레임 시간 기록과 연속 프레임 간격 분석을 이식했습니다. |
| LARP More Better [v0.5.1](https://github.com/larp-more-better/larp-more-better/releases/tag/v0.5.1) · [v0.5.2 Hotfix Experimental](https://github.com/larp-more-better/larp-more-better/releases/tag/v0.5.2-hotfix-experimental) | 두 배포 소스(`09feacd`, `42e1644`)를 대조했습니다. v0.5.1의 메모리 예산 정책을 참고해 관측기를 만들고, v0.5.2의 D3D12 분할 전환 처리와 8레인 그림자 연산, 화면 버퍼 3개 사용 방식을 각각 시험했습니다. |
| LARP More Better [v0.5.3 Experimental](https://github.com/larp-more-better/larp-more-better/releases/tag/v0.5.3-experimental) | 배포 소스(`1d8f7e7`)에서 빈 DirectStorage 요청의 작업자 깨우기 처리를 연구 사본에 이식해 단위 시험했습니다. |
| [VODKA v0.7.6](https://github.com/skuza-oss/vodka/tree/0f331e0875b1fec4acfb663a098a4d4bd7bc0fdc) · [ripsnortntear의 PR #2571](https://github.com/skuza-oss/vodka/pull/2571) | [57차](trials/57/)에서 두 태양광 타일 셰이더의 바인딩 선택을 이식했습니다. 짬뽕에서 각 파이프라인 생성 결과를 따로 기록합니다. |

### LARP More Better에서 가져온 변경과 시험 범위

아래 번호는 짬뽕의 시험 차수입니다. 0.5.2는 `42e1644`, 0.5.3은 `1d8f7e7` 배포 소스를 가리킵니다.

| 차수 | 기여와 적용 범위 |
|---|---|
| [15](trials/15/) | 0.5.2에서 Darner `710852a`와 ReVIctory `74ff043`을 거쳐 온 [잠금 분산 방식](goal-road/lmb-host-map.rs)을 참고했습니다. GPU 장치 손실 이후 이 시험 설정은 차단했습니다. |
| [18](trials/18/) · [20](trials/20/) | 0.5.2의 [상수 버퍼 복사 동기화](goal-road/lmb-snapshot.rs)를 이식했습니다. 별도로 C60의 [업로드 버퍼 연속 중복 참조 축소](goal-road/lmb-retain.rs)만 시험했고, 시간 초과 이후 해당 설정을 차단했습니다. |
| [24](trials/24/) | 0.5.2에서 셰이더 식별자 8개와 0 곱셈 보호 원칙을 가져와 [기존 번역기의 보호 기능](goal-road/lmb-zero.mjs)을 선택적으로 적용했습니다. |
| [33](trials/33/) · [37](trials/37/) | 33차는 0.5.2의 [8레인 그림자 연산 일부](goal-road/lmb-wave8.mjs)를 이식했습니다. 37차 그림자 마스크 처리는 비교 후 [별도로 구현](goal-road/lmb-mask-pack.mjs)했습니다. |
| [45](trials/45/)~[49](trials/49/) | 0.5.2와 0.5.3의 [RT 가속 구조 갱신 조건](goal-road/lmb-refit44.mjs)을 짬뽕에 맞게 구현했습니다. [46차](trials/46/)부터 적용한 재빌드용 임시 버퍼 확보는 별도 변경입니다. |

0.5.2에서 참고한 [지역 광원 RT 그림자 상한](goal-road/lmb-local-cap.mjs)은 별도 사본에서 단위 시험까지 진행했습니다. 기본 설정과 성능 측정에는 적용하지 않았습니다.

### 구현과 검증에 참고한 작업

- [MrEikka/JAXE `7f9a303`](https://git.gtahub.st/MrEikka/jaxe/src/commit/7f9a30373fc712ffde3bdec0cd7f7dc26ae4c5e5/crates/jaxe-gpu/src/sampler.rs#L166-L196)와 [r3vansith/LarperZ3n `2588e51`](https://git.gtahub.st/r3vansith/LarperZ3n/src/commit/2588e51a481520ddc0438589bbe2beb030340ae6/crates/larp-gpu/src/aniso16.rs#L1-L55)을 참고해 [이방성 필터 하한](engine/crates/larp-gpu/src/sampler.rs#L8-L32)을 구현했습니다. 기존 이방성 색상 필터에만 8× 또는 16× 하한을 지정할 수 있고 비교 필터와 단일 밉 레벨은 유지합니다.

- [Mothercore v0.3.1](https://github.com/motherforge/mothercore/releases/tag/v0.3.1)의 10초 단위 RT 작업 집계와 [Yotikz v2.7](https://github.com/Kosko4578/yotikz/releases/tag/v2.7)의 AMD RT 변환 행렬 검사에서 착안해 구간 계측과 비정상 행렬 처리를 구현했습니다.
- ByBogdy의 Bogdy Menu [v0.3.1](https://github.com/ByBogdy/bogdy-menu/tree/v0.3.1)과 [v1.0.0](https://github.com/ByBogdy/bogdy-menu/releases/tag/v1.0.0)의 장면 저장 및 카메라 재생 방식을 비교해 장면 일치 검증 기준을 정했습니다. 메뉴 모드는 로드하지 않았습니다.
- [PortWatch Lab](https://portwatch-vi.xyz/lab/)의 공개 측정 기준을 참고했습니다. 짬뽕의 수치는 로컬 시험 결과이며 공식 점수는 없습니다.

[84차 분석기](goal-road/lmb-rt84.mjs)는 VODKA 기반 짬뽕의 RT 소유권 기록과 Mothercore에서 착안한 구간 집계를 대조합니다. [분석 방법과 출처](trials/84/README.md)

[87차 분석기](goal-road/lmb-timing87.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕에서 시험한 간접광 셰이더의 GPU 시간을 대조합니다. [합성 시험 결과와 한계](trials/87/README.md)

[89차 분석기](goal-road/lmb-ab89.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕에서 시험한 간접광 셰이더 두 버전의 교대 순서와 GPU 시간 합계를 검사합니다. [측정 결과와 한계](trials/89/README.md)

[94차 분석기](goal-road/lmb-cfg94.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕의 그림자 셰이더에서 광선 조회를 중단한 다음 어느 분기를 실행하는지 비교합니다. [검증 결과와 한계](trials/94/README.md)

[95차 패치](goal-road/lmb-defer95-source.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반의 93차 격리 소스에서 초기 RT 조회를 포함한 명령 목록의 번역 시점을 조정합니다. 기존 제출 순서와 보호 검사를 유지합니다. [검증 결과와 한계](trials/95/README.md)

[96차 분석기](goal-road/lmb-repeat96.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕의 초기 RT 조회 724건과 두 실행의 프레임 시간을 대조합니다. [검증 결과와 한계](trials/96/README.md)

[97차 분석기](goal-road/lmb-ab97.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕의 로컬 그림자 두 종류에 대해 기존 코드와 분기 변경 코드의 GPU 시간과 간접 호출 수를 대조합니다. [검증 결과와 한계](trials/97/README.md)

[99차 분석기](goal-road/lmb-screen99.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕의 네이티브 4K 기록 7건에서 셰이더 묶음별 GPU 시간과 목표 달성에 필요한 절감 폭을 계산합니다. [검증 결과와 한계](trials/99/README.md)

[100차 분석기](goal-road/lmb-cohort100.mjs)는 [Kelvaroq](https://kelvaroq.eu/#memory) 0.3.1 test.46의 메모리 배치 규칙을 짬뽕의 기존 네이티브 4K 기록 9건에 대입했습니다. [직접 읽기 후보 모델](goal-road/lmb-placement100.mjs)은 Kelvaroq contributors의 엔진 소스와 `engine/NOTICE`(2026, GPL-3.0-or-later)를 참고해 작성했습니다. [Larp More Better v0.6.1](https://git.gtahub.st/larp-more-better/larp-more-better/releases)은 제작자 릴리스 설명으로 비교했습니다. [출처, 검증 결과와 미측정 항목](trials/100/README.md)

[101차 분석기](goal-road/lmb-uav101.mjs)는 [100차](trials/100/)에서 확인한 [Kelvaroq](https://kelvaroq.eu/#memory) contributors의 0.3.1 test.46과 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕의 동기화 조건 차이를 조사하기 위해 작성했습니다. [99차](trials/99/)의 기존 셰이더 98개를 UAV 사용 방식에 따라 분류했습니다. [검증 결과와 한계](trials/101/README.md)

[102차 카메라 검증 도구](goal-road/lmb-wake102.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕의 [95차](trials/95/) 격리 컨트롤러를 사용한 101·102차 기록을 대조합니다. [소스 변환기](goal-road/lmb-arm102-source.mjs)는 두 시험 이름을 추가한 변경을 재현합니다. [카메라 검증 결과와 측정 한계](trials/102/README.md)

[103차 포커스 확인 도구](goal-road/lmb-focus103.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕의 [102차 격리 컨트롤러](trials/102/)에 [포커스 상태 보고](goal-road/lmb-focus103-source.mjs)를 추가했습니다. [네이티브 4K 1분 측정 결과와 비교 한계](trials/103/README.md)

[104차 구간별 분석기](goal-road/lmb-holds104.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕의 [103차](trials/103/)와 104차 측정에서 카메라가 멈춘 세 구간을 따로 집계합니다. [104차 한정 마커 설정](goal-road/lmb-markers104.mjs)은 기본값으로 채택하지 않았습니다. [측정 결과와 장면 비교의 한계](trials/104/README.md)

[105차 GPU 집계기](goal-road/lmb-account105.mjs)는 [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반 짬뽕과 Windows 데스크톱 창 관리자가 동일한 3D 엔진을 사용한 시간을 대조했습니다. [계측 방법과 결과](trials/105/README.md)

외부 링크는 검토 당시의 원본 저장소와 릴리스를 가리킵니다. 일부 저장소와 태그는 현재 접근이 제한될 수 있습니다.

## 이력을 읽는 방법

1~50차의 각 커밋은 보관된 소스, 설정과 시험 보고서에서 한 차수를 복원한 기록입니다. 커밋 시각은 이력을 정리한 시각입니다. 같은 빌드를 재사용한 경우 설정이나 관측 결과만 달라질 수 있습니다. 차수별 문서에는 직전 실험 대비 바뀐 엔진 파일과 설정, 시험의 한계가 있습니다.

- `engine/`에는 위 VODKA 기준 커밋에서 달라진 소스 파일의 전문이 들어 있습니다. `upstream.json`의 목록에 있는 원본 파일과 합쳐 해당 차수의 작업 소스를 복원합니다. 현재 차수의 파일 집합만 쓰므로 이전 실험의 변경이 자동으로 누적되지 않습니다.
- `trials/NN/`에는 차수별 요약과 판정, 기록이 있는 경우 실행 설정과 수치가 들어 있습니다. 설정은 시험 당시의 요청값입니다. 실행이 중단된 차수에서 설정 적용을 보증하지 않습니다.
- `goal-road/`의 실험 도구는 보관된 최종 사본을 관련 차수에 배치했습니다. 게시본에서 로컬 볼륨 번호와 GPU 식별자는 각각 `JJAM_STORAGE_VOLUME`과 `JJAM_ADAPTER_LUID` 환경 변수로 분리했습니다. 공통 도구에는 후속 수정이 포함될 수 있습니다. 이 도구 중 일부는 별도의 로컬 작업 디렉터리, Windows SDK, 장치, 측정 원본이 필요합니다.
- 게임 데이터와 실행 파일, 프로필, 세이브, 추출한 게임 셰이더, 캐시, 원본 로그와 화면 캡처는 제외했습니다. 이 저장소만으로 게임은 실행되지 않습니다.

### 51차 이후 커밋 기준

검증을 통과한 개선은 차수마다 한 커밋으로 남깁니다. 오류가 남았거나 비교 조건을 충족하지 못했거나 개선이 확인되지 않은 차수는 로컬에만 기록하고 번호를 비웁니다. 이후 차수에서 고친 변경은 검증을 마친 버전에 포함합니다. 진단 도구와 하드웨어 시험은 그 범위에서만 평가하며, 유효한 실게임 측정이 있을 때만 평균 FPS와 하위 1%를 표에 적습니다. 외부 변경을 반영할 때는 위 출처 목록에 원본과 적용 범위를 함께 기록합니다.

### 복원과 무결성 확인

Node.js 22 이상과 Git을 사용합니다. 확인할 차수의 커밋에서 실행하세요. `../vodka.git`은 기준 커밋 객체가 있는 로컬 Git 저장소로 바꿉니다. 일반 저장소와 bare 저장소를 모두 지원합니다.

```sh
node tools/verify.mjs
node tools/materialize.mjs ../vodka.git --verify
node tools/materialize.mjs ../vodka.git ../restored-source
```

첫 명령은 차수별 기록과 수치를 검사합니다. 두 번째 명령은 전체 소스의 파일별 SHA-256을 상대 경로와 함께 정렬해 보관된 해시와 대조합니다. 세 번째 명령은 같은 검사를 통과한 뒤 새 폴더에 소스를 씁니다. 기존 폴더는 덮어쓰지 않습니다.

## 차수별 결과

하위 1% FPS는 가장 긴 1% 프레임의 평균 소요 시간으로 계산했습니다. 7~11차는 자동 캡처가 포함된 30초 정차 구간입니다. 17차 이후 표에 실린 값은 약 60초 측정입니다. 장면과 계측 부하가 달라 수치만으로 변경의 효과를 단정하기 어렵습니다. 대시는 유효한 측정값이 없음을 뜻합니다.

| 차수 | 실험 | 판정 | 평균 FPS | 하위 1% FPS | P99 ms |
|---|---|---|---:|---:|---:|
| [01](trials/01/) | PLAYER 자동 선택 검증 | 일부 확인 | — | — | — |
| [02](trials/02/) | 연출 시점에서 추가 입력 제한 | 일부 확인 | — | — | — |
| [03](trials/03/) | 게임 내부 패드로 좌우 회전 확인 | 일부 확인 | — | — | — |
| [04](trials/04/) | 관찰 중단 후 좌우 회전 검증 재개 | 조작 확인 | — | — | — |
| [05](trials/05/) | 상하 회전 판정의 축소 비율 점검 | 조작 실패 | — | — | — |
| [06](trials/06/) | 네이티브 4K에서 여섯 단계 자동 조작 검증 | 조작 검증 | — | — | — |
| [07](trials/07/) | FSR Quality 정차 성능 기준 측정 | 측정 | 36.499 | 32.412 | 29.115 |
| [08](trials/08/) | RT 가속 구조의 빠른 추적 우선 설정 비교 | 측정 | 36.939 | 34.822 | 28.310 |
| [09](trials/09/) | GPU와 명령 제출 시간 계측 | 측정 | 35.506 | 31.241 | 30.022 |
| [10](trials/10/) | 파이프라인 사용 이력을 예열에 반영 | 측정 | 36.913 | 34.898 | 28.322 |
| [11](trials/11/) | 제어기 재개와 분할 제출 계획 검증 | 측정 | 37.235 | 34.833 | 28.348 |
| [12](trials/12/) | 실시간 분할 시험 중 GPU 장치 손실 기록 | GPU 장치 손실 | — | — | — |
| [13](trials/13/) | FSR Quality 시험 사본 준비 | 실행 보류 | — | — | — |
| [14](trials/14/) | 기본 잠금 시험의 예열 구간 캡처 확인 | 측정 제외 | — | — | — |
| [15](trials/15/) | 잠금 분산 시험 중 GPU 장치 손실 기록 | GPU 장치 손실 | — | — | — |
| [16](trials/16/) | 후속 비교 사본의 실행 보류 | 실행 보류 | — | — | — |
| [17](trials/17/) | RT 참조 보호를 켜고 정차 구간 측정 | 측정 | 37.208 | 35.286 | 27.996 |
| [18](trials/18/) | 버퍼 복사 동기화 변경 비교 | 측정 | 37.078 | 34.204 | 28.631 |
| [19](trials/19/) | 네이티브 4K에서 RT 참조 보호 측정 | 측정 | 27.008 | 25.589 | 38.503 |
| [20](trials/20/) | 업로드 버퍼 참조 축소 시험 중단 | 시간 초과 | — | — | — |
| [21](trials/21/) | FSR Quality에서 GPU 작업별 비용 측정 | 측정 | 35.711 | 33.602 | 29.359 |
| [22](trials/22/) | 교체 셰이더의 상수 버퍼 선언 누락 확인 | 교체 거부 | — | — | — |
| [23](trials/23/) | 연결 정보 보완 후 셰이더 선택 규칙 확인 | 교체 생략 | — | — | — |
| [24](trials/24/) | 번역기에서 0 곱셈 보호를 선택 적용 | 측정 | 35.579 | 33.176 | 29.668 |
| [25](trials/25/) | 간접광 계산에서 이웃 값 재사용 시험 | 측정 | 35.391 | 32.809 | 30.152 |
| [26](trials/26/) | 그림자 후처리 계산 공유 시험 | 측정 | 35.482 | 33.198 | 29.872 |
| [27](trials/27/) | 셰이더 접근 순서 대조 후 실행 제외 | 오프라인 검토 | — | — | — |
| [28](trials/28/) | 작은 버퍼 복사를 컴퓨트 셰이더로 묶어 측정 | 측정 | 34.731 | 31.422 | 31.191 |
| [29](trials/29/) | 기본 복사 방식의 대조군 측정 | 측정 | 35.256 | 33.099 | 29.767 |
| [30](trials/30/) | 네이티브 4K 계측 종료 시점 점검 | 측정 제외 | — | — | — |
| [31](trials/31/) | 수면 조명 구역 분류 조건 수정 | 측정 | 35.548 | 33.108 | 29.733 |
| [32](trials/32/) | 네이티브 4K와 FSR Quality의 GPU 비용 비교 | 측정 | 26.209 | 24.746 | 39.968 |
| [33](trials/33/) | 그림자 계산에 8레인 연산 적용 | 측정 | 35.753 | 33.286 | 29.531 |
| [34](trials/34/) | 공유 힙 적용 후 긴 프레임이 이어져 시험 중단 | 중단 | — | — | — |
| [35](trials/35/) | 그림자 셰이더의 읽기 주소 계산 변경 | 측정 | 35.467 | 32.924 | 30.056 |
| [36](trials/36/) | 그래픽 큐의 연속 버퍼 복사 횟수 계측 | 측정 | 35.800 | 33.429 | 29.419 |
| [37](trials/37/) | 그림자 마스크 처리 시간 비교 | 측정 | 35.506 | 32.914 | 29.930 |
| [38](trials/38/) | 두 그림자 셰이더의 재질 판정 변경 | 측정 | 35.458 | 33.287 | 29.686 |
| [39](trials/39/) | 첫 그래픽 설정 23개 대조와 로딩 중단 기록 | 시간 초과 | — | — | — |
| [40](trials/40/) | 로딩 중 그래픽 큐의 최초 미완료 신호 추적 | 시간 초과 | — | — | — |
| [41](trials/41/) | 화면 버퍼 세 개로 월드 진입 확인 | 조작 확인 | — | — | — |
| [42](trials/42/) | 화면 버퍼 세 개로 FSR Quality 기준 측정 | 측정 | 35.641 | 33.214 | 29.501 |
| [43](trials/43/) | 반사 품질을 High로 올려 비용 측정 | 측정 | 35.276 | 32.675 | 30.096 |
| [44](trials/44/) | 화질 설정 다섯 개를 높인 시험에서 GPU 오류 기록 | GPU 장치 손실 | — | — | — |
| [45](trials/45/) | RT 가속 구조 갱신 조건과 명령 누락 점검 | 측정 | 34.922 | 32.788 | 30.139 |
| [46](trials/46/) | RT 재빌드용 임시 버퍼 부족 시 별도 공간 확보 | 측정 | 34.855 | 32.680 | 30.098 |
| [47](trials/47/) | 상세 GPU 계측을 끄고 FSR Quality 재측정 | 측정 | 36.655 | 34.745 | 28.258 |
| [48](trials/48/) | 상세 GPU 계측을 끄고 네이티브 4K 재측정 | 측정 | 26.578 | 25.320 | 39.120 |
| [49](trials/49/) | 작은 복사 병합 간격 변경 후 GPU 중단 기록 | GPU 장치 손실 | — | — | — |
| [50](trials/50/) | 분리된 RT 힙의 반환 지연을 하드웨어에서 검증 | 하드웨어 시험 | — | — | — |
| [53](trials/53/) | 4 MiB RT 힙의 세대별 회수 기록 추가 | 하드웨어 시험 | — | — | — |
| [55](trials/55/) | RT 타일 매핑 해제 대기열을 고정 힙 16개로 제한 | 하드웨어 시험 | — | — | — |
| [57](trials/57/) | 태양광 타일 셰이더 두 개의 바인딩 처리 수정 | 렌더링 경로 검증 | — | — | — |
| [63](trials/63/) | 네이티브 4K 경로 복원과 RT 구조 버퍼 주소 이력 기록 | 진단 도구 검증 | — | — | — |
| [66](trials/66/) | 네이티브 4K의 연속 지연과 하위 1% 시간 여유 검사 | 진단 도구 검증 | — | — | — |
| [67](trials/67/) | VODKA 카드 시간과 짬뽕 GPU 기록으로 RT 구조·그림자·간접광 비용 대조 | 분석 도구 검증 | — | — | — |
| [75](trials/75/) | 여러 네이티브 4K 실행에서 셰이더별 시간과 기록 누락을 대조 | 분석 도구 검증 | — | — | — |
| [78](trials/78/) | 같은 실행에서 셰이더 두 버전의 GPU 시간과 합계를 검증 | 분석 도구 검증 | — | — | — |
| [80](trials/80/) | 셰이더 변형 328개의 연산 순서 대조 및 GPU 자원 감소 후보 선별 | 분석 도구 검증 | — | — | — |
| [84](trials/84/) | 월드 진입과 카메라 측정 구간에서 RT 생략 기록과 소유권 거부 횟수 분리 | 분석 도구 검증 | — | — | — |
| [87](trials/87/) | 합성 간접광 셰이더의 GPU 실행 시간을 순서별로 대조 | 분석 도구 검증 | — | — | — |
| [89](trials/89/) | 간접광 셰이더 교차 측정의 횟수와 GPU 시간 대조 | 분석 도구 검증 | — | — | — |
| [94](trials/94/) | 그림자 셰이더의 광선 조회 종료 경로 검사 | 분석 도구 검증 | — | — | — |
| [95](trials/95/) | 초기 RT 소비 목록의 번역 지연과 제출 순서 확인 | 격리 실험 검증 | — | — | — |
| [96](trials/96/) | 초기 RT 수정 반복 검증 및 1분 프레임 재계산 | 분석 도구 검증 | — | — | — |
| [97](trials/97/) | RT 그림자 셰이더 두 쌍의 교대 시간과 간접 호출 검산 | 분석 도구 검증 | — | — | — |
| [99](trials/99/) | 기존 네이티브 4K 7개 실행의 작업별 시간과 절감 시나리오 | 분석 도구 검증 | — | — | — |
| [100](trials/100/) | Kelvaroq의 직접 읽기 후보와 VRAM 예산·대기 시간 대조 | 분석 도구 검증 | — | — | — |
| [101](trials/101/) | 연산 셰이더 98개의 배리어와 UAV 읽기·쓰기·원자 연산 분류 | 분석 도구 검증 | — | — | — |
| [102](trials/102/) | 첫 시점 전환 신호 확인 시각 조정과 네 방향 카메라 이동 확인 | 조작 검증 | — | — | — |
| [103](trials/103/) | 포커스 안정 확인 후 네이티브 4K 카메라 1분 측정 | 조작 검증 · 단일 표본 | 26.550 | 25.132 | 39.336 |
| [104](trials/104/) | 카메라가 멈춘 세 구간의 프레임 시간과 30 FPS까지의 차이 | 분석 도구 검증 · 단일 표본 | 26.596 | 24.917 | 39.648 |
| [105](trials/105/) | 게임과 데스크톱 창 관리자의 GPU 사용률을 동시 측정 | 계측 검증 · 단일 표본 | 27.483 | 25.951 | 38.123 |
