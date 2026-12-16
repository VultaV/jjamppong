# 11차 · 제어기 재개와 분할 제출 계획 검증

**측정**

오른쪽 회전 후 별도 제어기에서 이어서 여섯 동작을 중복 없이 마쳤다. 실제 제출 순서를 유지한 채 분할로 앞당길 수 있는 시간의 상한을 계산했다.

| 구간 | 프레임 | 평균 FPS | 하위 1% FPS | P99 ms | 최장 ms |
|---|---:|---:|---:|---:|---:|
| 30.026초 | 1118 | 37.235 | 34.833 | 28.348 | 29.195 |

조작 후 첫 2초를 제외한 정차 구간입니다. 자동 캡처 비용이 포함됩니다.

[판정과 수치](result.json) · [실행 설정](config.json) · [이력과 출처](../../README.md)

## 소스 복원

`[11/50]`으로 시작하는 커밋에서 복원 도구를 사용하세요. 전체 소스 SHA-256은 `5c1bfcd7f2e0b018fe6a5b9e7484a1c66161dc97a71449110f2a893f03aba7c5`입니다.

### 직전 차수에서 달라진 소스

동일한 소스를 사용했습니다.

### 이전 실행 설정과의 차이

- `LARP_SEND_AS_PREPARED` `미지정` → `"report"`
- `LARP_SEND_AS_PREPARED_PARTS` `미지정` → `"2"`
- `drawnReceipt` `"72c708deeae53f751b000480dbd4d8fc6d5a692960f4ea7e8e1bd15b2ceda75d"` → `미지정`
- `tracePreset` `미지정` → `"submission-plan"`

### 이 차수에 배치한 실험 도구

- [pilot-gallery.mjs](../../goal-road/pilot-gallery.mjs)
- [pilot-gallery.template.html](../../goal-road/pilot-gallery.template.html)
- [pilot-low-report.mjs](../../goal-road/pilot-low-report.mjs)
- [pilot-low-view.mjs](../../goal-road/pilot-low-view.mjs)
