# 67차 · 네이티브 4K 광선 추적 비용 분석

기준 엔진은 [63차](../63/)와 같다. 분석기는 VODKA의 카드 시간 보고와 짬뽕의 GPU 구간 합계 및 카메라 기록을 대조한다. [기반 코드와 기여자](../../README.md#sources-and-credits)와 [DXR 가속 구조 옵션](https://learn.microsoft.com/en-us/windows/win32/api/d3d12/ne-d3d12-d3d12_raytracing_acceleration_structure_build_flags)을 참고했다. 게임 파일과 실험 중인 빌드 옵션은 포함하지 않았다.

## 사용법

Node.js 24에서 합성 테스트 5건을 실행할 수 있다. 실제 분석에는 별도로 검증한 분 단위 보고서와 그 보고서에 기록된 원본 로그가 필요하다. 파일 형식은 [합성 예제](../../goal-road/lmb-tlas67-portable.test.mjs)를 참고한다.

~~~sh
node --test goal-road/lmb-tlas67-portable.test.mjs
node goal-road/lmb-tlas67-gpu.mjs review.json play.log.err
~~~

## 해석

- 로그 해시와 카메라 이벤트를 대조하고, 네이티브 4K 30 FPS 목표에서 한 분 안에 완전히 들어오는 구간만 사용한다. 단일 그래픽 큐와 지정한 셰이더가 있는 기록을 대상으로 한다.
- 각 구간의 GPU 클록으로 시간을 환산한 뒤 구간별 프레임 수로 가중 평균한다. rtBuild는 BLAS와 TLAS를 포함한다. 두 그림자 셰이더와 간접광 수집 단계인 gather2dc3, gather940c는 compute에 이미 들어 있다. compute39f0은 기능을 확인하지 못해 해시로만 구분한다.
- 복사 대기와 명령 목록 사이의 공백은 겹칠 수 있다. 이 값을 총시간에 더하거나 그대로 절감 가능 시간으로 해석하면 안 된다. 선택 항목이 일부 구간에서 빠지면 null로 표시한다.
- 로컬 32차의 11개 구간, 1,480프레임을 재계산한 결과가 이전 검증과 일치했다. 실제 실행 모드, 프레임 생성 여부와 화질은 별도로 확인해야 한다. 이 도구는 성능 개선을 판정하지 않는다.

소스 SHA-256 eef6a14f54db126e5782389fab727c7833cba90fd1583652863835290edac207
