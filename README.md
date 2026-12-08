# SleepSense (슬립센스)
**카페인 경구 약동학 · 공개 로컬 수면 음향 DSP · 생체리듬 지표(SRI · SJL) 기반 개인 수면 분석 프로토타입 웹앱**

---

## 제출 문서 바로가기

| 문서 | PDF (최종본 · A4) | Markdown (웹 바로 읽기) |
| :--- | :--- | :--- |
| **최종 보고서 (발표 대체 문서, 8p)** | [SleepSense_final_report.pdf](docs/SleepSense_final_report.pdf) | [docs/final_report.md](docs/final_report.md) |
| **AI 협업 및 문제 해결 기록서 (4p)** | [SleepSense_ai_collaboration_log.pdf](docs/SleepSense_ai_collaboration_log.pdf) | [docs/ai_collaboration_log.md](docs/ai_collaboration_log.md) |
| **자동화 회귀 · 6단계 SNR 스윕 (20/20 PASS)** | [tests/verification_results.json](tests/verification_results.json) | [실행 화면 스크린샷 모음](docs/screenshots/) |

---

## 핵심 기능 4가지 (동료심사 문헌 13편 참고 · 합성 회귀 검증 20/20 PASS)
1. **카페인 약동학 & 생활 요인 시뮬레이터 (`src/caffeine.js`)**
   - 국내 시판 mL 기준 10종 프리셋과 **1-구획 경구 Bateman 모델**($F=1.0$, $k_a = 4.6\,\text{h}^{-1}$, $T_{\max} \approx 45$분), **CYP1A2 반감기 선택 가이드**(일반 비흡연 `5.0h` · 흡연 `3.5h` · 경구피임약/임신/고민감 `7.0h`) 탑재
   - `35.0 mg` 참고선은 **Gardiner et al. (2023)** `107mg@8.8h(32.6mg)`과 `217.5mg@13.2h(36.0mg)`의 평균(`34.3mg`) 사이에서 반올림 채택한 내부 가정(체중 미반영)
   - 7종 비카페인 선행 요인(근거 강도가 메타분석·소규모 실험 `n=12`·횡단 설문·리뷰·휴리스틱으로 혼재하므로 **균일 초기 감점 `-3점`**과 연구 설계 등급을 병기)
2. **수면 음향 수집 & 공개 로컬 DSP v2.1 분석기 (`src/audioAnalyzer.js`)**
   - **3가지 입력 모드**: ① 검증 시뮬레이션(5종 8kHz PCM16 합성 WAV) ② 짧은 클립 파일 업로드(`≤10분` 제한) ③ 실시간 마이크(100ms 특징값만 스트리밍 추출, 원본 PCM 즉시 폐기)
   - `8,000 Hz` · `100ms` 홉 · `1024-pt` Hann FFT(`Δf = 7.81 Hz/bin`), **`80~4000 Hz` 무공백 3대역 분할**(합 `1.00`), 해부학 추정 대신 중립 음향 명칭(**저주파 우세형 `avgLow ≥ 0.72` / 중주파 동반형 `0.45 ≤ avgLow < 0.72`**) 적용
   - 6단계 배경·SNR 붕괴 스윕(1:1 겹침 `≥0.4s` 매칭, 각 2건): 저소음(`-35/-28.1 dBFS`)은 `v1·v2.1` 동일(P/R `100%`), `v1` 임계(`-26 dBFS`) 초과 구간(`-23/-18.4 dBFS`)에서 `v2.1` 우위(지속시간 축소 동반), 저SNR(`+7.2/+7.1 dB`)에서 `v2.1` 부분/완전 붕괴 확인
3. **수면 시간축 & NSF 권고 · 4축 초기 지수 (`src/sleepScorer.js`)**
   - 자정 경계 정규화 + **Hirshkowitz (2015)** 청년 권장 `7.0~9.0h` 및 **Ohayon (2017, NSF)** 연속성 권고 3기준(`효율 ≥85%`, `입면 ≤30분`, `WASO ≤20분`) 자동 판정
   - 4축 초기 휴리스틱 배점(수면 시간 35 · 효율 25 · 음향 20 · **취침 전 자극 억제 20**)을 문헌 권고와 구분 제공
4. **생체리듬(SRI · SJL) · 비모수 상관(Spearman $\rho$ / 95% CI) & 표본 가드 (`src/insights.js`)**
   - **시연용 합성 14일 예시 로그** 내장 · **Phillips (2017)** 원식 $\text{SRI} = -100 + 200 P$ · **Wittmann (2006)** 사회적 시차(`SJL`) 산출
   - 순서형 기상 컨디션(1~5점)에 대해 **Spearman $\rho$와 Fisher z 95% CI**를 산출하고, **낮·취침 전 선행 요인 vs 같은 밤 결과 지표(수면시간·코골이)** 분리 및 **양군 $n\ge 5$ 최소 표본 가드**(미달 항목은 `핵심 우선` 제외·탐색 참고 분리) 적용

---

## 실행 방법
### 방법 1. 로컬 HTTP 서버 실행 (권장 — 실시간 마이크 권한 지원)
```powershell
node server.js
```
또는 Windows에서 `start_sleepsense.bat`을 더블클릭한 뒤 브라우저에서 `http://127.0.0.1:4173/` 접속

### 방법 2. 설치 없이 바로 열기
`index.html` 파일을 Chrome / Edge 브라우저로 직접 열기 (시뮬레이션 · 짧은 파일 업로드 · 카페인 · 대시보드 · 상관 분석 모두 오프라인 동작)

---

## 자동화 검증 실행
```powershell
node scripts/generate_samples.js
node tests/verify.js
```
- `samples/` 폴더에 5종의 8kHz 16-bit PCM WAV 합성 파일 생성 (`quiet`, `snoring`, `fan_noise`, `restless`, `apnea_pause` 40s)
- `tests/verification_results.json`에 **20/20 PASS** 합성 회귀 검증 및 6단계 배경·SNR 붕괴 스윕 결과 저장

---

## 한계 및 주의사항
- **실측 검증 부재 (최우선 한계):** 모든 검증 결과는 수식 확인, 시연용 합성 14일 로그, 합성 WAV 기반이며 실제 인체 수면 기록이나 수동 라벨링 침실 녹음 검증을 수행하지 않은 기능 시연 프로토타입입니다.
- **의학적 비대체 및 다인실 제약:** PSG · PSQI · 수면내시경(DISE) · 물리 음압(`dB SPL`)을 대체할 수 없으며, 기숙사 다인실에서는 룸메이트 소음 혼입 및 동의 없는 타인 녹음 윤리 문제가 발생하므로 **단독 침실(자취·1인실)** 환경으로 적용 범위를 한정합니다.
- **장시간 녹음 제약:** 8시간 Float32 PCM 메모리 제약(`16kHz≈1.84 GB`, `44.1kHz≈5.08 GB`)으로 파일 업로드는 `≤10분` 클립 전용이며, 실시간 스트리밍도 브라우저 백그라운드 절전과 시작 3초 고정 배경 보정 한계가 존재합니다.
- **소표본 불확실성 · 기대 편향:** 14일 소표본은 95% 신뢰구간이 넓으며, 자가보고 기상 컨디션은 사용자의 사전 기대 편향에서 독립적이지 않습니다.
