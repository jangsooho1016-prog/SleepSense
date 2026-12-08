# SleepSense (슬립센스)
**카페인 경구 약동학 · 수면 음향 DSP · 생체리듬 지표(SRI · SJL) 기반 로컬 수면 품질 분석 · 개선 웹앱**

---

## 제출 문서 바로가기

| 문서 | PDF (최종본 · A4) | Markdown (웹 바로 읽기) |
| :--- | :--- | :--- |
| **최종 보고서 (발표 대체 문서, 8p)** | [SleepSense_final_report.pdf](docs/SleepSense_final_report.pdf) | [docs/final_report.md](docs/final_report.md) |
| **AI 협업 및 문제 해결 기록서 (4p)** | [SleepSense_ai_collaboration_log.pdf](docs/SleepSense_ai_collaboration_log.pdf) | [docs/ai_collaboration_log.md](docs/ai_collaboration_log.md) |
| **자동화 회귀 검증 결과 (18/18 PASS)** | [tests/verification_results.json](tests/verification_results.json) | [실행 화면 스크린샷 모음](docs/screenshots/) |

---

## 핵심 기능 4가지 (동료심사 문헌 13편 참고 · 합성 회귀 검증 18/18 PASS)
1. **카페인 약동학 & 생활 요인 시뮬레이터 (`src/caffeine.js`)**
   - 국내 시판 식약처·브랜드 용량(mL) 기준 10종 프리셋(아메리카노 2샷 355mL 150mg, 콜드브루 355mL 155mg, 몬스터 355mL 100mg, 핫식스 250mL 60mg 등)과 **1-구획 경구 흡수-제거 Bateman 모델**($F=1.0$, $k_a = 4.6\,\text{h}^{-1}$, $T_{\max} \approx 45$분)로 체내 잔존 곡선 및 `35.0 mg` 참고 컷오프 시각 산출(체중 미반영 내부 모델 가정)
   - **Gardiner et al. (2023)** 메타분석 8.8h(107mg) · 13.2h(217.5mg) 기준선 및 집단 평균(-45분 TST · -7% 효율) 문헌 참고 표기
   - 7종 비카페인 방해 요인(문헌 6종: 취침 3시간 이내 야식 · 음주 · 1시간 발광 화면[Chang 4h 노출 단순화 참고] · 1시간 고강도 운동 · 침실 고온·다습[과열] · 오후 3시 이후 30분 이상 낮잠 + 휴리스틱 1종: 스트레스)
2. **수면 음향 수집 & DSP v2.1 신호 분석기 (`src/audioAnalyzer.js`)**
   - **3가지 입력 모드**: ① 검증 시뮬레이션(5종 결정론적 합성 오디오) ② `.wav`/`.mp3` 파일 업로드(25백분위 배경 보정) ③ 실시간 마이크(시작 3초 고정 보정)
   - 디지털 상대 음량(`dBFS`)과 상대 레벨 차 `SNR(dB) = 피크 − 배경 기준선`을 분리 계산하며, 4단계 배경소음 스윕(`-35 ~ -18 dBFS`)에서 `v2.1`은 배경 오탐률 `0%` · 이벤트 정밀도/재현율 `100%` 유지
   - **Pevernagie et al. (2010)** 참고: `80~500 Hz` 에너지 비율 `avgLow ≥ 0.72` 구개형 vs `0.45 ≤ avgLow < 0.72` 혼합형 분류 및 **10초+ 코골이 중단 후 재개 (참고 패턴)** 탐지(비진단 고지 포함)
3. **수면 시간 추적 & NSF 전문가 권고 · 4축 점수화 (`src/sleepScorer.js`)**
   - 자정 경계 시각 정규화 + **Hirshkowitz et al. (2015)** 청년 권장 `7.0~9.0시간` 및 **Ohayon et al. (2017, NSF)** 전문가 합의 수면 질 권고 3기준(`효율 ≥85%`, `입면 ≤30분`, `WASO ≤20분`) 자동 판정
   - 문헌 권고 기준과 구분해 사용자 직관 이해용 4축 휴리스틱 종합 지수(시간 35 · 효율 25 · 야간 음향 20 · 자극 억제 20) 제공
4. **생체리듬(SRI · SJL) · 독립 상관 분석 & 개선 제안 (`src/insights.js`)**
   - **시연용 합성 14일 예시 로그** 내장 · **Phillips et al. (2017)** 원식 $\text{SRI} = -100 + 200 P$ (자가기록 1분 에폭 근사) 및 **Wittmann et al. (2006)** 평일·주말 **사회적 시차(SJL)** 자동 산출
   - 자체 4축 점수 순환 상관을 배제하기 위해 **독립 결과변수(기상 컨디션 1~5점)** 기반 피어슨 상관계수($r$) · 요인별 차이($\Delta$), 문헌 근거표(13편) 및 생활 습관 개선 제안 생성(선택적 `AI 상담 프롬프트 복사` 지원)

---

## 실행 방법
### 방법 1. 로컬 HTTP 서버 실행 (권장 — 실시간 마이크 권한 지원)
```powershell
node server.js
```
또는 Windows에서 `start_sleepsense.bat`을 더블클릭한 뒤 브라우저에서 `http://127.0.0.1:4173/` 접속

### 방법 2. 설치 없이 바로 열기
`index.html` 파일을 Chrome / Edge 브라우저로 직접 열기 (시뮬레이션 · WAV 파일 업로드 · 카페인 · 대시보드 · 코칭 기능 모두 오프라인 동작)

---

## 자동화 검증 실행
```powershell
node scripts/generate_samples.js
node tests/verify.js
```
- `samples/` 폴더에 5종의 테스트용 16-bit PCM WAV 파일 생성 (`quiet`, `snoring`, `fan_noise`, `restless`, `apnea_pause` 40s)
- `tests/verification_results.json`에 **18/18 PASS** 합성 회귀 검증 및 4단계 배경소음 스윕(`-35/-28/-23/-18 dBFS`) 결과 저장

---

## 한계 및 주의사항
- 본 앱은 생활 습관 개선을 돕는 참고용 도구이며, 수면다원검사(PSG) · PSQI 임상 척도 등 의학적 진단을 대체하지 않습니다.
- 보정 없는 일반 마이크는 절대 물리 음압(`dB SPL`)을 측정할 수 없으며, `10초+ 코골이 중단 후 재개` 패턴만으로 자세 변경에 의한 정상 조용한 호흡과 임상 무호흡을 구분할 수 없습니다.
- 브라우저 탭 백그라운드 절전 정책으로 인해 장시간(7~8시간) 무중단 마이크 녹음은 네이티브 앱 대비 제약이 있습니다.
- 카페인 반감기는 개인별 유전(CYP1A2 효소) 및 컨디션에 따라 크게 달라질 수 있습니다.
