# SleepSense (슬립센스)

**낮에 마신 카페인과 생활 습관, 밤의 침실 소리, 수면 기록을 한 화면에서 함께 보는 개인 수면 분석 웹앱입니다.**

설치할 것 없이 브라우저에서 바로 실행되며, 모든 데이터는 내 컴퓨터(브라우저) 안에서만 처리됩니다.

![SleepSense 대시보드](docs/screenshots/01_dashboard.png)

---

## 주요 기능

| 탭 | 할 수 있는 일 |
| :--- | :--- |
| **수면 기록** | 취침·기상 시각, 잠들기까지 걸린 시간, 중간에 깬 시간, 기상 컨디션을 입력하면 수면 점수와 최근 추이를 보여줍니다. |
| **카페인과 생활 요인** | 마신 음료(아메리카노, 에너지 음료 등 10종 프리셋 또는 직접 입력)와 시각을 넣으면 취침 시각에 몸에 남은 카페인 양을 그래프로 보여주고, 오늘 커피를 몇 시까지 마셔도 되는지 알려줍니다. 늦은 야식·음주·취침 전 스마트폰 같은 생활 요인도 함께 체크합니다. |
| **수면 음향 분석** | 침실 소리를 분석해 코골이, 뒤척임, 외부 소음, 숨 멈춤으로 의심되는 구간을 타임라인에 표시합니다. 샘플 소리, 녹음 파일 업로드, 실시간 마이크 중에서 고를 수 있습니다. |
| **상관관계와 개선 제안** | 쌓인 기록을 바탕으로 "카페인을 늦게 마신 날 컨디션이 어땠는지" 같은 관계를 보여주고, 내일 바꿔볼 수면 습관을 제안합니다. |

기록은 브라우저에 자동 저장되며, JSON 파일로 내보내거나 샘플 데이터로 되돌릴 수 있습니다.

## 스크린샷

| 카페인 잔존량 곡선 | 코골이 감지 |
| :---: | :---: |
| ![카페인](docs/screenshots/02_caffeine.png) | ![코골이](docs/screenshots/04_audio_snoring.png) |
| **선풍기 소음 구분 (v1 대 v2)** | **상관관계와 개선 제안** |
| ![선풍기 소음](docs/screenshots/03_audio_fan_v1v2.png) | ![인사이트](docs/screenshots/05_insights.png) |

---

## 실행 방법

### 방법 1. 로컬 서버로 실행 (권장)

[Node.js](https://nodejs.org/)가 설치되어 있어야 합니다. 별도 패키지 설치(`npm install`)는 필요 없습니다.

```bash
node server.js
```

브라우저에서 <http://127.0.0.1:4173/> 에 접속합니다.
Windows에서는 `start_sleepsense.bat`을 더블클릭하면 서버 실행과 브라우저 열기가 한 번에 됩니다.

> 실시간 마이크 기능은 브라우저 보안 정책상 이 방법으로 실행해야 동작합니다.

### 방법 2. 파일 바로 열기

`index.html`을 Chrome 또는 Edge로 직접 엽니다. 실시간 마이크를 뺀 나머지 기능은 모두 쓸 수 있습니다.

## 사용 방법 (처음 써 볼 때)

1. 처음 열면 **14일치 예시 기록**이 들어 있어 모든 화면을 바로 둘러볼 수 있습니다. 기록 날짜는 그날 저녁(카페인을 마시고 잠자리에 든 날) 기준입니다.
2. **수면 음향 분석** 탭에서 `검증 시뮬레이션` 모드를 고르고 `반복 코골이 · 뒤척임` 샘플을 분석해 감지 결과를 확인해 보세요.
3. **카페인과 생활 요인** 탭에서 오늘 마신 음료를 추가하면 취침 시각의 잔존 카페인과 권장 마감 시각이 바로 바뀝니다.
4. **수면 기록** 탭에서 오늘 기록을 저장하면 점수와 상관관계 분석에 반영됩니다.

---

## 기술 스택

- **HTML · CSS · JavaScript (Vanilla)**: 프레임워크와 외부 라이브러리 없이 구현
- **Web Audio API · getUserMedia**: 마이크 입력과 음향 처리
- **Canvas**: 그래프 직접 렌더링
- **localStorage**: 기록 저장
- **Node.js**: 로컬 서버(`server.js`)와 테스트 실행용

## 폴더 구조

```
SleepSense/
├── index.html              # 앱 화면
├── styles.css
├── server.js               # 로컬 HTTP 서버 (의존성 없음)
├── start_sleepsense.bat    # Windows 원클릭 실행
├── src/
│   ├── app.js              # 화면 제어, 탭 전환, 저장/불러오기
│   ├── caffeine.js         # 카페인 잔존량 계산, 생활 요인
│   ├── audioAnalyzer.js    # 수면 음향 분석 (코골이·뒤척임·소음 감지)
│   ├── sleepScorer.js      # 수면 시간·효율 판정과 수면 점수
│   ├── insights.js         # 상관관계 분석과 개선 제안
│   ├── charts.js           # 그래프 그리기
│   └── sampleData.js       # 14일 예시 기록
├── samples/                # 테스트용 합성 수면 소리 WAV 5종
├── scripts/                # 샘플 생성, 스크린샷·PDF 내보내기, 공용 정적 서버(static_server.js)
├── tests/verify.js         # 자동 검증 테스트
└── docs/                   # 최종 보고서, AI 협업 기록, 스크린샷
```

## 테스트

```bash
node scripts/generate_samples.js   # 합성 샘플 WAV 생성
node tests/verify.js               # 자동 검증 26개 항목 실행
```

카페인 계산, 수면 점수, 음향 감지(파일·실시간 마이크 경로), 상관관계 분석, 로컬 서버 경로 검사까지 26개 항목을 검사하며, 결과는 `tests/verification_results.json`에 저장됩니다.

---

## 주의사항

- **의료 진단 도구가 아닙니다.** 수면다원검사 등 병원 검사를 대체할 수 없으며, 결과는 참고용입니다.
- 실제 사람의 수면 기록이 아니라 **합성 데이터로 검증한 프로토타입**입니다.
- 파일 업로드는 **10분 이하** 녹음만 지원합니다.
- 다른 사람의 소리가 함께 녹음되지 않도록 **1인 침실** 사용을 전제로 합니다. 임신 중에는 카페인 기준이 달라 대상에서 제외합니다.

## 관련 문서

알고리즘, 수식, 참고 문헌, 검증 수치와 한계 분석은 아래 문서에 정리했습니다.

| 문서 | PDF | Markdown |
| :--- | :--- | :--- |
| 최종 보고서 (8쪽) | [SleepSense_final_report.pdf](docs/SleepSense_final_report.pdf) | [final_report.md](docs/final_report.md) |
| AI 협업 및 문제 해결 기록서 (4쪽) | [SleepSense_ai_collaboration_log.pdf](docs/SleepSense_ai_collaboration_log.pdf) | [ai_collaboration_log.md](docs/ai_collaboration_log.md) |
| 자동 검증 결과 | [verification_results.json](tests/verification_results.json) | |
