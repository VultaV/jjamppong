# 66차 · 네이티브 4K 30 FPS 프레임 시간 분석

엔진은 [63차](../63/)와 같다. 이 도구는 짬뽕의 기존 분 단위 기록과 장면 비교 절차를 사용한다. 기준 소스와 기여자는 [프로젝트 출처](../../README.md#sources-and-credits)에 정리했다.

## 실행

Node.js 24에서 [분석 도구](../../goal-road/native-budget66.mjs)의 합성 테스트는 측정 자료 없이 실행할 수 있다.

~~~sh
node --test goal-road/native-budget66.test.mjs
~~~

측정 자료가 있으면 다음 중 한 방식으로 검사한다. 각 us 파일은 첫 번째 표시에서 다음 표시까지의 시간부터 한 줄에 한 구간을 마이크로초 단위로 기록한다.

~~~sh
node goal-road/native-budget66.mjs --single review.json frametimes.us
node goal-road/native-budget66.mjs pair.json reviewA.json framesA.us reviewB.json framesB.us
~~~

단일 모드는 검증된 네이티브 분 단위 보고서의 프레임 범위, 총시간, SHA-256과 하위 1%를 대조한다. 두 기록 모드는 추가로 스키마 1의 장면 비교 기록과 두 실행의 전체 프레임 로그 해시를 대조한다. 필요한 입력 필드는 [합성 예제](../../goal-road/native-budget66.test.mjs)에 있다. 실제 세이브, 로그, 화면은 배포하지 않는다.

## 판정 범위

모든 시작 프레임에서 누적 시간이 처음 1초 이상인 구간을 찾아 가장 느린 구간과 빠른 구간을 표시한다. 구간은 서로 겹친다. 평균 목표는 30 FPS, 하위 1%의 잠정 기준은 25 FPS다. 가장 느린 1%에 해당하는 프레임 수를 올림하고 해당 프레임들의 평균 시간을 구한다. low1MarginMs는 40ms에서 그 평균 시간을 뺀 값이다. 음수이면 기준에 미달한다.

기록 재시도, 시간대 이탈, 세이브 불일치, 사전 화면 거절을 확인한다. 정지 화면만으로 같은 카메라 궤적이나 날씨를 입증할 수 없으므로 성능 우열은 자동 판정하지 않는다. 합성 테스트 6건과 로컬 완료 기록 2건의 재계산을 검증했다.

소스 SHA-256 eef6a14f54db126e5782389fab727c7833cba90fd1583652863835290edac207
