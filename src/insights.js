/**
 * SleepSense - Module 4: Evidence-Based Circadian Metrics (SRI & Social Jetlag),
 * Non-Parametric Ordinal Correlation (Spearman rho + 95% CI) & Sample-Guarded Sleep Guidance
 *
 * Methodological safeguards:
 * - Uses Spearman rank correlation (rho) + Fisher z 95% CI against ordinal morning mood (1..5),
 *   NOT Pearson r against 4-axis totalScore (eliminating mathematical coupling).
 * - Enforces minimum group sample size (MIN_GROUP_SAMPLE_N = 5 in both with/without groups)
 *   before assigning empirical priority ranking or 'HIGH' recommendation badges.
 * - Separates daytime/pre-sleep antecedents (factorImpacts) from same-night sleep outcomes (nightOutcomeImpacts).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./caffeine.js'), require('./sleepScorer.js'));
  } else {
    root.SleepSense = root.SleepSense || {};
    root.SleepSense.Insights = factory(root.SleepSense.Caffeine, root.SleepSense.SleepScorer);
  }
})(typeof self !== 'undefined' ? self : this, function (Caffeine, SleepScorer) {
  'use strict';

  const MIN_GROUP_SAMPLE_N = 5;

  const EVIDENCE_REFERENCES = [
    {
      id: 'gardiner2023',
      citation: 'Gardiner et al. (2023)',
      journal: 'Sleep Medicine Reviews',
      finding: '24개 대조연구 메타분석: 카페인이 총 수면시간 평균 -45분·효율 -7%·입면 +9분과 연관. 107 mg 커피는 8.8시간 전, 217.5 mg 고용량은 13.2시간 전 컷오프 도출.',
      appliedIn: 'Bateman 약동학(F=1.0, ka=4.6h⁻¹, Tmax≈45m) + 32.6~36.0mg 사이 반올림 35mg 참고선 및 문헌 기준선 병기'
    },
    {
      id: 'phillips2017',
      citation: 'Phillips et al. (2017)',
      journal: 'Scientific Reports',
      finding: 'SRI = -100 + 200·P(24h 동일 상태 확률) 정의. 대학생 불규칙 수면군은 생체시계 지연 및 학업 성취(r=0.37) 저하와 연관.',
      appliedIn: '1분 에폭(M=1440) 자가기록 근사 이진 벡터 기반 원식(-100+200P) SRI 산출'
    },
    {
      id: 'wittmann2006',
      citation: 'Wittmann et al. (2006)',
      journal: 'Chronobiology International',
      finding: '평일(MSW)과 주말(MSF) 수면 중간점 차이인 사회적 시차(SJL) 정의. 생체·사회 시간 불일치가 피로·각성제 의존과 연관.',
      appliedIn: '기록 날짜(그날 저녁) 기준 금·토 밤을 주말로 구분해 MSW·MSF·SJL 계산 및 개선 제안'
    },
    {
      id: 'hirshkowitz_ohayon',
      citation: 'Hirshkowitz (2015) · Ohayon (2017)',
      journal: 'Sleep Health (NSF)',
      finding: 'NSF 전문가 합의 권고: 청년(18~25세)·성인 권장 수면 7~9시간, 양질의 수면 연속성 권고(효율 ≥85%, 입면 ≤30분, WASO ≤20분).',
      appliedIn: '7.0~9.0h 수면시간 기준 및 대시보드 NSF 3기준 자동 판정'
    },
    {
      id: 'pevernagie2010',
      citation: 'Pevernagie et al. (2010)',
      journal: 'Sleep Medicine Reviews',
      finding: '코골이 스펙트럼의 저주파(<500Hz) 집중과 광대역(>500Hz) 확장 특성을 정리. 무호흡(기류 중단 ≥10s)은 음향만으로 진단 불가.',
      appliedIn: 'DSP v2.1 dBFS/SNR 분리, 저주파 우세(avgLow≥0.72)·중주파 동반(0.45~0.72) 휴리스틱 분류 및 10초+ 중단 참고 패턴'
    },
    {
      id: 'gardiner2025',
      citation: 'Gardiner et al. (2025) · Ebrahim (2013)',
      journal: 'Sleep Medicine Reviews · ACER',
      finding: '음주는 입면 단축 체감과 달리 REM 수면 억제 및 수면 후반부 각성·코골이 증가와 연관.',
      appliedIn: '취침 전 선행 요인(음주, 메타분석 근거) 및 탐색 참고 안내'
    },
    {
      id: 'chang2015',
      citation: 'Chang et al. (2015)',
      journal: 'PNAS',
      finding: '성인 12명 2주 입원 실험에서 취침 전 4시간 연속 발광 eBook 노출 시 멜라토닌 리듬 약 1.5시간 지연 및 다음날 각성도 저하 보고.',
      appliedIn: '취침 전 1시간 화면 체크(소규모 실험 기반 일상 단순화 참고 항목)'
    },
    {
      id: 'stutz_chung_okamoto_lovato',
      citation: 'Stutz (2019) · Chung (2020) · Okamoto-Mizuno (2012) · Lovato (2010)',
      journal: 'Sports Med · IJERPH · J Physiol Anthropol · Prog Brain Res',
      finding: '취침 1h 고강도 운동(메타분석), 3h 이내 식사(대학생 횡단 설문), 고온·다습 침실(리뷰), 30분+ 낮잠(리뷰)의 수면 저해 연관성 보고.',
      appliedIn: '근거 강도 혼재를 감안한 균일 초기 감점(-3점) + 연구 설계 등급 병기'
    }
  ];

  function mean(arr) {
    if (!arr.length) return 0;
    return arr.reduce((a, b) => a + b, 0) / arr.length;
  }

  function stdDev(arr) {
    if (arr.length < 2) return 0;
    const m = mean(arr);
    const variance = arr.reduce((sum, v) => sum + Math.pow(v - m, 2), 0) / arr.length;
    return Math.sqrt(variance);
  }

  function pearsonCorrelation(xs, ys) {
    if (!xs.length || xs.length !== ys.length || xs.length < 3) return 0;
    const mx = mean(xs);
    const my = mean(ys);
    let num = 0;
    let dx2 = 0;
    let dy2 = 0;
    for (let i = 0; i < xs.length; i++) {
      const dx = xs[i] - mx;
      const dy = ys[i] - my;
      num += dx * dy;
      dx2 += dx * dx;
      dy2 += dy * dy;
    }
    const denom = Math.sqrt(dx2 * dy2);
    if (denom === 0) return 0;
    return Math.round((num / denom) * 100) / 100;
  }

  /**
   * Assign average fractional ranks (1..n) with exact tie handling for Spearman rho.
   */
  function assignAverageRanks(values) {
    const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const ranks = new Array(values.length);
    let i = 0;
    while (i < indexed.length) {
      let j = i;
      while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) {
        j++;
      }
      const avgRank = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) {
        ranks[indexed[k].i] = avgRank;
      }
      i = j + 1;
    }
    return ranks;
  }

  /**
   * Spearman rank correlation (rho) — appropriate for ordinal 1..5 morning mood scale.
   */
  function spearmanCorrelation(xs, ys) {
    if (!xs.length || xs.length !== ys.length || xs.length < 3) return 0;
    const rx = assignAverageRanks(xs);
    const ry = assignAverageRanks(ys);
    return pearsonCorrelation(rx, ry);
  }

  /**
   * Approximate 95% confidence interval for Spearman rho via Fisher z-transformation
   * with Bonett-Wright standard error: SE(z) = sqrt((1 + rho^2 / 2) / (n - 3)).
   */
  function spearmanCI95(rho, n) {
    if (n < 4) {
      return { ciLow: -1.0, ciHigh: 1.0, includesZero: true };
    }
    const clamped = Math.max(-0.999, Math.min(0.999, rho));
    const z = 0.5 * Math.log((1 + clamped) / (1 - clamped));
    const se = Math.sqrt((1 + (clamped * clamped) / 2) / (n - 3));
    const margin = 1.96 * se;
    const lo = Math.tanh(z - margin);
    const hi = Math.tanh(z + margin);
    const ciLow = Math.round(lo * 100) / 100;
    const ciHigh = Math.round(hi * 100) / 100;
    return {
      ciLow,
      ciHigh,
      includesZero: ciLow <= 0 && ciHigh >= 0
    };
  }

  /**
   * Exact Sleep Regularity Index (SRI) per Phillips et al. (2017), Scientific Reports:
   * SRI = -100 + 200 * P (1-minute epoch self-report binary approximation).
   */
  function computeSleepRegularityIndex(enrichedLogs) {
    const sorted = (enrichedLogs || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length < 2) {
      return { score: null, rawMatchPct: null, label: '데이터 부족', pairs: 0, citation: 'Phillips et al. (2017), Scientific Reports' };
    }

    const M = 1440;
    const vectors = sorted.map((log) => {
      const vec = new Uint8Array(M);
      const sleepStart = log.bedMin + (Number(log.sleepLatencyMin) || 0);
      const sleepEnd = log.wakeMin;
      for (let m = sleepStart; m < sleepEnd; m++) {
        const mod = ((Math.round(m) % M) + M) % M;
        vec[mod] = 1;
      }
      return vec;
    });

    let matchedEpochs = 0;
    const pairs = vectors.length - 1;
    for (let i = 0; i < pairs; i++) {
      const a = vectors[i];
      const b = vectors[i + 1];
      for (let j = 0; j < M; j++) {
        if (a[j] === b[j]) matchedEpochs++;
      }
    }

    const pMatch = matchedEpochs / (M * pairs);
    const rawMatchPct = Math.round(pMatch * 1000) / 10;
    const score = Math.round((-100 + 200 * pMatch) * 10) / 10;

    let label = '불규칙 (자체 구간)';
    let level = 'poor';
    if (score >= 86) {
      label = '규칙적 (자체 구간)';
      level = 'excellent';
    } else if (score >= 75) {
      label = '양호 · 주말 변동 (자체 구간)';
      level = 'good';
    } else if (score >= 60) {
      label = '보통 · 변동 주의 (자체 구간)';
      level = 'fair';
    }

    return {
      score,
      rawMatchPct,
      label,
      level,
      pairs,
      citation: 'Phillips et al. (2017), Scientific Reports'
    };
  }

  /**
   * Social Jetlag (SJL = |MSF - MSW|) per Wittmann et al. (2006), Chronobiology International.
   * `log.date` is the evening the night starts. Free nights are the nights BEFORE free days,
   * i.e. Friday and Saturday evenings (Sunday night precedes a Monday work day).
   */
  function isFreeNight(dateStr) {
    const parts = String(dateStr || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
    const dow = new Date(parts[0], parts[1] - 1, parts[2]).getDay();
    return dow === 5 || dow === 6;
  }

  function computeSocialJetlag(enrichedLogs) {
    const workMidpoints = [];
    const freeMidpoints = [];

    (enrichedLogs || []).forEach((log) => {
      const free = isFreeNight(log.date);
      if (free === null) return;
      const sleepStart = log.bedMin + (Number(log.sleepLatencyMin) || 0);
      const midpointMin = (sleepStart + log.wakeMin) / 2;
      if (free) {
        freeMidpoints.push(midpointMin);
      } else {
        workMidpoints.push(midpointMin);
      }
    });

    if (workMidpoints.length === 0 || freeMidpoints.length === 0) {
      return {
        sjlMin: null,
        sjlHours: null,
        mswStr: '--:--',
        msfStr: '--:--',
        workDays: workMidpoints.length,
        freeDays: freeMidpoints.length,
        label: '평일·주말 기록 필요',
        level: 'good',
        citation: 'Wittmann et al. (2006), Chronobiology International'
      };
    }

    const msw = mean(workMidpoints);
    const msf = mean(freeMidpoints);
    const sjlMin = Math.round(Math.abs(msf - msw));
    const sjlHours = Math.round((sjlMin / 60) * 10) / 10;

    let label = '안정 (1시간 미만)';
    let level = 'excellent';
    if (sjlMin >= 90) {
      label = '높음 (만성 생체시차 주의)';
      level = 'poor';
    } else if (sjlMin >= 60) {
      label = '주의 (주말 리듬 이동)';
      level = 'fair';
    } else if (sjlMin >= 30) {
      label = '경미한 차이';
      level = 'good';
    }

    return {
      sjlMin,
      sjlHours,
      mswStr: Caffeine.formatMinutesToHHMM(msw),
      msfStr: Caffeine.formatMinutesToHHMM(msf),
      workDays: workMidpoints.length,
      freeDays: freeMidpoints.length,
      label,
      level,
      citation: 'Wittmann et al. (2006), Chronobiology International'
    };
  }

  function enrichLogs(logs, defaultHalfLife) {
    const hl = defaultHalfLife || 5.0;
    return (logs || []).map((log) => {
      const evalResult = SleepScorer.evaluateSleepSession(
        Object.assign({}, log, { halfLifeHours: log.halfLifeHours || hl })
      );
      const timeline = Caffeine.resolveSleepTimeline(log.bedTime, log.wakeTime);
      const hasLateCaffeine = (log.caffeineIntakes || []).some((item) => {
        const m = Caffeine.normalizeIntakeMinute(item.time);
        return m >= 16 * 60 && Number(item.mg) >= 40;
      });
      const totalCaffeineMg = (log.caffeineIntakes || []).reduce(
        (s, it) => s + (Number(it.mg) || 0),
        0
      );
      return Object.assign({}, log, {
        eval: evalResult,
        bedMin: timeline.bedMin,
        wakeMin: timeline.wakeMin,
        hasLateCaffeine,
        totalCaffeineMg
      });
    });
  }

  function analyzeHistory(rawLogs, userSettings) {
    const settings = userSettings || {};
    const halfLifeHours = Number(settings.halfLifeHours) || 5.0;
    const typicalDoseMg = Number(settings.typicalDoseMg) || 150;
    const logs = enrichLogs(rawLogs, halfLifeHours);

    if (logs.length === 0) {
      return {
        count: 0,
        minGroupSampleN: MIN_GROUP_SAMPLE_N,
        enrichedLogs: [],
        summary: null,
        sri: computeSleepRegularityIndex([]),
        socialJetlag: computeSocialJetlag([]),
        correlations: [],
        factorImpacts: [],
        nightOutcomeImpacts: [],
        recommendations: [],
        cutoffGuide: Caffeine.calculateRecommendedCutoff(
          '23:30',
          typicalDoseMg,
          halfLifeHours,
          Number(settings.targetThresholdMg) || Caffeine.SAFE_BEDTIME_RESIDUAL_MG
        ),
        references: EVIDENCE_REFERENCES
      };
    }

    const scores = logs.map((l) => l.eval.totalScore);
    const moods = logs.map((l) => Number(l.subjectiveFeeling) || 3);
    const durations = logs.map((l) => l.eval.totalSleepHours);
    const efficiencies = logs.map((l) => l.eval.sleepEfficiency);
    const residuals = logs.map((l) => l.eval.residualCaffeineMg);
    const latencies = logs.map((l) => Number(l.sleepLatencyMin) || 0);
    const snores = logs.map((l) => (l.audioSummary ? Number(l.audioSummary.snoreCount) || 0 : 0));
    const bedMins = logs.map((l) => l.bedMin);
    const factorCounts = logs.map((l) => (l.lifestyleFactors || []).length);

    const avgScore = Math.round(mean(scores) * 10) / 10;
    const avgMood = Math.round(mean(moods) * 100) / 100;
    const avgSleepHours = Math.round(mean(durations) * 100) / 100;
    const avgEfficiency = Math.round(mean(efficiencies) * 10) / 10;
    const avgResidualCaffeine = Math.round(mean(residuals) * 10) / 10;
    const avgBedMin = Math.round(mean(bedMins));
    const bedtimeStdMin = Math.round(stdDev(bedMins));
    const nsfAllPassDays = logs.filter((l) => l.eval.nsfChecks.passedCount === 3).length;

    const sri = computeSleepRegularityIndex(logs);
    const socialJetlag = computeSocialJetlag(logs);

    // Spearman rank correlation (rho) + 95% CI against ordinal 1..5 morning mood
    // Explicitly separates daytime/pre-sleep antecedents from same-night sleep outcomes
    const correlations = [
      {
        id: 'caffeine',
        label: '취침 시 잔존 카페인(mg)',
        role: 'antecedent',
        roleLabel: '낮·취침 전 선행',
        outcome: '기상 컨디션(1~5점)',
        rho: spearmanCorrelation(residuals, moods),
        n: logs.length
      },
      {
        id: 'lifestyle',
        label: '취침 전 방해 요인 개수',
        role: 'antecedent',
        roleLabel: '낮·취침 전 선행',
        outcome: '기상 컨디션(1~5점)',
        rho: spearmanCorrelation(factorCounts, moods),
        n: logs.length
      },
      {
        id: 'duration',
        label: '총 수면 시간(시간)',
        role: 'same_night_outcome',
        roleLabel: '같은 밤 결과 지표',
        outcome: '기상 컨디션(1~5점)',
        rho: spearmanCorrelation(durations, moods),
        n: logs.length
      },
      {
        id: 'snore',
        label: '수면 중 코골이 횟수',
        role: 'same_night_outcome',
        roleLabel: '같은 밤 결과 지표',
        outcome: '기상 컨디션(1~5점)',
        rho: spearmanCorrelation(snores, moods),
        n: logs.length
      }
    ].map((c) => {
      const ci = spearmanCI95(c.rho, c.n);
      const absR = Math.abs(c.rho);
      let strength = '약한 순위상관';
      if (absR >= 0.7) strength = '강한 순위상관';
      else if (absR >= 0.45) strength = '뚜렷한 순위상관';
      else if (absR >= 0.25) strength = '보통 순위상관';
      return Object.assign(c, {
        r: c.rho, // alias for UI convenience
        ciLow: ci.ciLow,
        ciHigh: ci.ciHigh,
        includesZero: ci.includesZero,
        interpretation: ci.includesZero
          ? `${strength} (95% CI에 0 포함 · 불확실)`
          : `${strength} (vs 기상 컨디션)`
      });
    });

    // Daytime / pre-sleep antecedent impacts ONLY (separate from same-night acoustic outcomes!)
    const factorImpacts = [];

    const lateCafDays = logs.filter((l) => l.hasLateCaffeine);
    const earlyCafDays = logs.filter((l) => !l.hasLateCaffeine);
    if (lateCafDays.length >= 2 && earlyCafDays.length >= 2) {
      const avgMoodWith = Math.round(mean(lateCafDays.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
      const avgMoodWithout = Math.round(mean(earlyCafDays.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
      const deltaMood = Math.round((avgMoodWith - avgMoodWithout) * 100) / 100;
      const deltaLatency =
        Math.round((mean(lateCafDays.map((l) => l.sleepLatencyMin || 0)) - mean(earlyCafDays.map((l) => l.sleepLatencyMin || 0))) * 10) / 10;
      const meetsMinSample = lateCafDays.length >= MIN_GROUP_SAMPLE_N && earlyCafDays.length >= MIN_GROUP_SAMPLE_N;
      factorImpacts.push({
        id: 'lateCaffeine',
        label: '오후 4시 이후 카페인 섭취',
        role: 'antecedent',
        daysWith: lateCafDays.length,
        daysWithout: earlyCafDays.length,
        meetsMinSample,
        avgMoodWith,
        avgMoodWithout,
        deltaMood,
        extraNote: deltaLatency > 0 ? '입면 시간 평균 +' + deltaLatency + '분 차이' : ''
      });
    }

    Caffeine.LIFESTYLE_FACTORS.forEach((f) => {
      const withF = logs.filter((l) => (l.lifestyleFactors || []).includes(f.id));
      const withoutF = logs.filter((l) => !(l.lifestyleFactors || []).includes(f.id));
      if (withF.length >= 2 && withoutF.length >= 2) {
        const avgMoodWith = Math.round(mean(withF.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
        const avgMoodWithout = Math.round(mean(withoutF.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
        const deltaMood = Math.round((avgMoodWith - avgMoodWithout) * 100) / 100;
        const meetsMinSample = withF.length >= MIN_GROUP_SAMPLE_N && withoutF.length >= MIN_GROUP_SAMPLE_N;
        factorImpacts.push({
          id: f.id,
          label: f.label,
          role: 'antecedent',
          evidenceGrade: f.evidenceGrade,
          daysWith: withF.length,
          daysWithout: withoutF.length,
          meetsMinSample,
          avgMoodWith,
          avgMoodWithout,
          deltaMood,
          extraNote: f.description
        });
      }
    });

    // Sort: factors meeting MIN_GROUP_SAMPLE_N (>=5 in BOTH groups) FIRST, then exploratory small-sample factors
    factorImpacts.sort((a, b) => {
      if (a.meetsMinSample !== b.meetsMinSample) return a.meetsMinSample ? -1 : 1;
      return a.deltaMood - b.deltaMood;
    });

    // Same-night sleep outcome companion metrics (kept strictly separate from pre-sleep antecedents!)
    const nightOutcomeImpacts = [];
    const highSnoreDays = logs.filter((l) => l.audioSummary && l.audioSummary.snoreCount >= 4);
    const quietDays = logs.filter((l) => l.audioSummary && l.audioSummary.snoreCount < 4);
    if (highSnoreDays.length >= 2 && quietDays.length >= 2) {
      const avgMoodWith = Math.round(mean(highSnoreDays.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
      const avgMoodWithout = Math.round(mean(quietDays.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
      const deltaMood = Math.round((avgMoodWith - avgMoodWithout) * 100) / 100;
      const meetsMinSample = highSnoreDays.length >= MIN_GROUP_SAMPLE_N && quietDays.length >= MIN_GROUP_SAMPLE_N;
      nightOutcomeImpacts.push({
        id: 'highSnoring',
        label: '야간 코골이 빈번 (4회 이상 · 동반 결과)',
        role: 'same_night_outcome',
        daysWith: highSnoreDays.length,
        daysWithout: quietDays.length,
        meetsMinSample,
        avgMoodWith,
        avgMoodWithout,
        deltaMood,
        extraNote: '낮의 선행 요인이 아닌 같은 밤 수면 중 음향 결과 지표입니다.'
      });
    }

    const avgBedTimeStr = Caffeine.formatMinutesToHHMM(avgBedMin);
    const targetThresholdMg = Number(settings.targetThresholdMg) || Caffeine.SAFE_BEDTIME_RESIDUAL_MG;
    const cutoffGuide = Caffeine.calculateRecommendedCutoff(
      avgBedTimeStr,
      typicalDoseMg,
      halfLifeHours,
      targetThresholdMg
    );
    const gardinerCutoff = Caffeine.getGardinerLiteratureBenchmarks(avgResidualCaffeine, avgBedTimeStr);

    const recommendations = [];

    // 1. Caffeine cutoff — strictly separates (A) empirical 16:00 log comparison from (B) Bateman PK model cutoff time
    const lateImpact = factorImpacts.find((f) => f.id === 'lateCaffeine');
    const cafPriority = lateImpact && lateImpact.meetsMinSample ? 'HIGH' : 'MEDIUM';
    const modelSentence = `약동학 모델 계산(기준 ${cutoffGuide.cutoffTime}): 평균 취침(${avgBedTimeStr})·반감기(${halfLifeHours}h)·${typicalDoseMg}mg 가정에서 ${targetThresholdMg.toFixed(0)}mg 아래로 내려가는 모델 계산 시각은 ${cutoffGuide.cutoffTime}이며(데이터 실측 컷오프 아님), Gardiner(2023) 107mg(8.8h 전)은 ${gardinerCutoff.standard107CutoffTime}, 217.5mg(13.2h 전)은 ${gardinerCutoff.highDose217CutoffTime}입니다.`;
    let cafEvidence = `평균 취침 시각(${avgBedTimeStr})·반감기(${halfLifeHours}h)·${typicalDoseMg}mg 가정에서 ${targetThresholdMg.toFixed(0)}mg 참고선 이하가 되는 약동학 모델 계산 시각은 ${cutoffGuide.cutoffTime}입니다.`;
    if (lateImpact) {
      const d = lateImpact.deltaMood;
      const direction =
        d < 0
          ? `${Math.abs(d).toFixed(2)}점 낮았습니다`
          : d > 0
          ? `${d.toFixed(2)}점 높았습니다`
          : '같았습니다';
      const sampleNote = lateImpact.meetsMinSample
        ? `양군 n≥${MIN_GROUP_SAMPLE_N} 충족`
        : `양군 n≥${MIN_GROUP_SAMPLE_N} 미충족 · 탐색 참고`;
      cafEvidence = `① 기록 비교(기준 16:00): 오후 4시 이후 섭취일(n=${lateImpact.daysWith})은 미섭취일(n=${lateImpact.daysWithout})보다 기상 컨디션이 ${direction}(${lateImpact.avgMoodWith} vs ${lateImpact.avgMoodWithout}점, ${sampleNote}). ② ${modelSentence}`;
    }
    recommendations.push({
      priority: cafPriority,
      category: '카페인 관리 · Gardiner 2023 (메타분석)',
      title: `약동학 모델 참고 컷오프: ${cutoffGuide.cutoffTime} 이전 (${typicalDoseMg}mg · 취침 ${avgBedTimeStr} · ${targetThresholdMg.toFixed(0)}mg 기준)`,
      evidence: cafEvidence,
      action: `${cutoffGuide.cutoffTime} 이후에는 디카페인 커피(약 10 mg)나 무카페인 음료로 대체해 보세요. (일반 수면 위생 제안)`
    });

    // 2. Top sufficient-sample (n >= 5 both groups) pre-sleep lifestyle antecedent
    const topQualifiedLifestyle = factorImpacts.find(
      (f) => f.id !== 'lateCaffeine' && f.meetsMinSample && f.deltaMood < -0.3
    );
    if (topQualifiedLifestyle) {
      const fMeta = Caffeine.LIFESTYLE_FACTORS.find((x) => x.id === topQualifiedLifestyle.id);
      recommendations.push({
        priority: 'MEDIUM',
        category: `취침 전 선행 요인 · ${(fMeta && fMeta.citation) || '수면 위생'} (${(fMeta && fMeta.evidenceGrade) || '참고'})`,
        title: `선행 요인 점검: '${topQualifiedLifestyle.label}' 줄이기`,
        evidence: `발생일(n=${topQualifiedLifestyle.daysWith}) vs 미발생일(n=${topQualifiedLifestyle.daysWithout})로 양군 n≥5 기준을 충족했으며, 평균 기상 컨디션 차이는 ${topQualifiedLifestyle.deltaMood.toFixed(2)}점(${topQualifiedLifestyle.avgMoodWith}점 vs ${topQualifiedLifestyle.avgMoodWithout}점)입니다.`,
        action:
          topQualifiedLifestyle.id === 'lateScreen'
            ? 'Chang et al.(2015, 성인 12명 실험)은 취침 전 4시간 연속 발광 eBook 노출 시 멜라토닌 지연을 보고했습니다. 취침 전 발광 화면 노출 시간과 밝기를 줄여 보세요.'
            : topQualifiedLifestyle.extraNote
      });
    }

    // 3. Circadian Regularity: SRI (Phillips 2017) & Social Jetlag (Wittmann 2006)
    if ((sri.score !== null && sri.score < 88) || (socialJetlag.sjlMin !== null && socialJetlag.sjlMin >= 40) || bedtimeStdMin >= 35) {
      const evidenceParts = [];
      evidenceParts.push(sri.score !== null ? `현재 SRI는 ${sri.score}점(${sri.label})이고,` : '현재 SRI는 기록 부족으로 계산되지 않았습니다.');
      evidenceParts.push(
        socialJetlag.sjlMin !== null
          ? `평일 밤 수면 중간점(MSW ${socialJetlag.mswStr})과 주말 밤(MSF ${socialJetlag.msfStr}) 차이는 ${socialJetlag.sjlMin}분입니다.`
          : `사회적 시차는 평일 밤·주말 밤(금·토) 기록이 모두 있어야 계산됩니다(현재 평일 ${socialJetlag.workDays}일 · 주말 ${socialJetlag.freeDays}일).`
      );
      if (bedtimeStdMin >= 35) evidenceParts.push(`취침 시각 표준편차는 ±${bedtimeStdMin}분입니다.`);
      recommendations.push({
        priority: (sri.score !== null && sri.score < 75) || (socialJetlag.sjlMin !== null && socialJetlag.sjlMin >= 60) ? 'HIGH' : 'MEDIUM',
        category: '생체리듬 정합 · Phillips 2017 · Wittmann 2006',
        title:
          socialJetlag.sjlMin !== null
            ? `수면 규칙성(SRI ${sri.score !== null ? sri.score : '--'}) 관리 및 사회적 시차(${socialJetlag.sjlMin}분) 축소`
            : `수면 규칙성(SRI ${sri.score !== null ? sri.score : '--'}) 관리`,
        evidence: evidenceParts.join(' '),
        action: '주말과 평일의 기상 시각 격차를 줄이고, 기상 후 아침 자연광 노출을 늘리는 일반 수면 위생 습관을 실천해 보세요.'
      });
    }

    // 4. Exploratory small-sample observations (n < 5) — NEVER assigned 'HIGH' ('핵심 우선')!
    const smallSampleFactors = factorImpacts.filter((f) => !f.meetsMinSample && f.deltaMood < -0.5);
    const snoreOutcome = nightOutcomeImpacts[0];
    if (smallSampleFactors.length > 0 || snoreOutcome) {
      const parts = [];
      if (snoreOutcome) {
        parts.push(`야간 코골이 빈번(n=${snoreOutcome.daysWith}, Δ ${snoreOutcome.deltaMood.toFixed(2)}점, 같은 밤 결과)`);
      }
      smallSampleFactors.slice(0, 2).forEach((f) => {
        parts.push(`${f.label}(n=${f.daysWith}, Δ ${f.deltaMood.toFixed(2)}점)`);
      });
      recommendations.push({
        priority: 'EXPLORATORY',
        category: '소표본 탐색 참고 (양군 n<5 · 순위 제외)',
        title: '표본 부족 항목 — 5일 이상 추가 기록 후 재평가 권장',
        evidence: `${parts.join(' · ')} 항목은 발생일이 ${MIN_GROUP_SAMPLE_N}일 미만이라 통계적 우선순위('핵심 우선') 부여 대상에서 제외했습니다.`,
        action: '음주·야식·고온 침실·코골이 기록이 각 5일 이상 쌓인 뒤 재분석하면 신뢰도 높은 개인 패턴을 확인할 수 있습니다. (의학적 진단 아님)'
      });
    }

    return {
      count: logs.length,
      minGroupSampleN: MIN_GROUP_SAMPLE_N,
      enrichedLogs: logs,
      summary: {
        avgScore,
        avgMood,
        avgSleepHours,
        avgEfficiency,
        avgResidualCaffeine,
        avgLatencyMin: Math.round(mean(latencies)),
        avgBedTimeStr,
        bedtimeStdMin,
        nsfAllPassDays
      },
      sri,
      socialJetlag,
      correlations,
      factorImpacts,
      nightOutcomeImpacts,
      cutoffGuide,
      gardinerCutoff,
      recommendations,
      references: EVIDENCE_REFERENCES
    };
  }

  return {
    MIN_GROUP_SAMPLE_N,
    EVIDENCE_REFERENCES,
    pearsonCorrelation,
    spearmanCorrelation,
    spearmanCI95,
    computeSleepRegularityIndex,
    computeSocialJetlag,
    isFreeNight,
    enrichLogs,
    analyzeHistory
  };
});
