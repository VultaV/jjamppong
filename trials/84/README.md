# 84차 · RT 작업 생략 기록의 측정 구간 대조

월드 진입 중 한 번만 출력된 경고와 벤치마크 중 발생한 작업 생략을 구분하기 위해 [오프라인 분석기](../../goal-road/lmb-rt84.mjs)를 추가했다. [skuza와 VODKA 기여자들의 v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) 기반의 짬뽕 로그를 처리한다. 기존 구간 기록 방식은 [Mothercore v0.3.1](https://github.com/motherforge/mothercore/releases/tag/v0.3.1)을 참고했다. 기반 코드의 기여자는 [출처와 기여](../../README.md#sources-and-credits)에 적었다.

## 실행

Node.js 24에서 첫 명령은 합성 입력만 사용한다. 두 번째는 동일한 실행이 끝난 뒤 보존한 두 파일을 읽는다. Guard 모드, 10초 구간 기록, 그림자 명령 기록, 카메라 1분 프로토콜이 필요하다.

~~~sh
node --test goal-road/lmb-rt84.test.mjs
node goal-road/lmb-rt84.mjs play.log.err frametimes.us
~~~

## 해석

- 첫 Present는 기준점이다. 카메라 시작 이벤트 바로 다음 프레임부터 누적 60초에 처음 도달한 프레임까지를 측정 범위로 잡는다. 10초 보고서가 단 한 프레임이라도 겹치면 전체를 `overlap`으로 분류한다. 경계에 걸친 보고서는 정확한 생략 시점을 알려주지 않는다.
- `siteDrops`는 테이블에 지정된 프로그램의 CPU 측 생략 횟수다. `ownerRejected`는 소유권 검사 누계를 인접 보고서 간 차이로 환산했다. 미준비 경고는 셰이더별 최초 한 번만 기록된다. 그림자 기록은 별도의 해시 집합과 보고 주기를 사용한다. 이 값은 서로 더하지 않는다.
- 각 보고 구간에서 프레임 시간의 합과 최대값, 100ms 초과 건수를 검산한다. 카운터 역행, 누락, 잘못된 시계와 중복 경고는 거부한다. 보고되지 않은 끝부분은 `unreportedTail` 프레임이다. 완결된 보고서가 없는 시기의 합계는 null이다.

[합성 검사](../../goal-road/lmb-rt84.test.mjs) 27건과 로컬 9회분의 보고서 150개를 검증했다. 1분과 겹친 보고서는 62개다. CPU 집계만으로 GPU에서의 실제 광선 실행이나 화질을 판정할 수 없다. 기존 성능 검증 판정과 엔진은 그대로 유지했다.

기준 소스 SHA-256은 `eef6a14f54db126e5782389fab727c7833cba90fd1583652863835290edac207`이다.
