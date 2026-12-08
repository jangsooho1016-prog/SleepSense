/**
 * SleepSense - Module 4: Evidence-Based Circadian Metrics (SRI & Social Jetlag),
 * Correlation Analysis & Personalized Sleep Coaching Engine
 *
 * Literature implemented:
 * 1. Phillips et al. (2017), Scientific Reports & Lunsford-Avery et al. (2018): Sleep Regularity Index (SRI 0..100)
 * 2. Wittmann et al. (2006), Chronobiology International: Social Jetlag (SJL = |MSF - MSW|)
 * 3. Gardiner et al. (2023), Sleep Medicine Reviews: Caffeine cutoff (8.8h) & sleep loss meta-analysis
 * 4. Gardiner et al. (2025), Sleep Medicine Reviews & Ebrahim et al. (2013): Alcohol REM suppression & snoring
 * 5. Ohayon et al. (2017), Sleep Health (NSF): Continuity criteria (SE >=85%, SOL <=30m, WASO <=20m)
 * 6. Pevernagie et al. (2010), Sleep Medicine Reviews: Snoring acoustics (<500Hz vs >500Hz) & >=10s apnea pause
 * 7. Chang et al. (2015), PNAS: Evening light delays melatonin ~1.5h
 * 8. Stutz et al. (2019), Sports Medicine; Chung et al. (2020), IJERPH; Okamoto-Mizuno & Mizuno (2012)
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

  const EVIDENCE_REFERENCES = [
    {
      id: 'gardiner2023',
      citation: 'Gardiner et al. (2023)',
      journal: 'Sleep Medicine Reviews',
      finding: '24개 대조연구 메타분석: 카페인이 총 수면시간 평균 -45분·효율 -7%·입면 +9분과 연관. 107 mg 커피는 8.8시간 전, 217.5 mg 고용량은 13.2시간 전 컷오프 도출.',
      appliedIn: 'Bateman 약동학(F=1.0, ka=4.6h⁻¹, Tmax≈45m) + 35mg 참고 기준선 및 문헌 기준선 병기'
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
      appliedIn: '요일별 평일/주말 자동 구분을 통한 MSW·MSF·SJL 계산 및 개선 제안'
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
      finding: '구개형 코골이는 <500Hz 조화음 집중, 비구개/혼합형은 >500Hz 광대역 성분 동반. 무호흡(기류 중단 ≥10s)은 음향만으로 진단 불가.',
      appliedIn: 'DSP v2.1 dBFS/SNR 분리, avgLow 비율(≥0.72 vs 0.45~0.72) 분류 및 10초+ 중단 참고 패턴'
    },
    {
      id: 'gardiner2025',
      citation: 'Gardiner et al. (2025) · Ebrahim (2013)',
      journal: 'Sleep Medicine Reviews · ACER',
      finding: '음주는 입면 단축 체감과 달리 REM 수면 억제 및 수면 후반부 각성·코골이 증가와 연관.',
      appliedIn: '생활 요인 음주 반영 및 음주+코골이 개선 제안'
    },
    {
      id: 'chang2015',
      citation: 'Chang et al. (2015)',
      journal: 'PNAS',
      finding: '취침 전 4시간 연속 발광 eBook 노출(5일) 시 내인성 멜라토닌 리듬 약 1.5시간 지연 및 다음날 각성도 저하 보고.',
      appliedIn: '취침 전 1시간 화면 체크(일상 단순화 참고 항목) 및 야간 화면 줄이기 제안'
    },
    {
      id: 'stutz_chung_okamoto_lovato',
      citation: 'Stutz (2019) · Chung (2020) · Okamoto-Mizuno (2012) · Lovato (2010)',
      journal: 'Sports Med · IJERPH · J Physiol Anthropol · Prog Brain Res',
      finding: '고강도 운동은 취침 1h 이내 방해, 취침 3h 이내 식사는 WASO 증가, 실생활 침구 조건 고온·다습은 SWS·REM 저하, 30분+ 낮잠은 수면 관성과 연관.',
      appliedIn: '6종 문헌 근거 방해요인(스트레스 1종은 휴리스틱) 기준 정리'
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
   * Compute EXACT Sleep Regularity Index (SRI) per Phillips et al. (2017), Scientific Reports:
   * SRI = -100 + (200 / (M * (N - 1))) * sum_{i=1..N-1} sum_{j=0..M-1} delta(s_{i,j}, s_{i+1,j})
   * Maps completely random sleep (P = 0.5) to 0 and perfectly regular sleep (P = 1.0) to 100.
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

    // NOTE: Band labels below are app-defined interpretive labels (not clinical cutoffs from Phillips 2017)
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
   * Compute Social Jetlag (SJL = |MSF - MSW|) per Wittmann et al. (2006), Chronobiology International.
   * Uses actual calendar day-of-week of each log's wake-up date (Sat/Sun = free day, Mon-Fri = workday).
   */
  function computeSocialJetlag(enrichedLogs) {
    const workMidpoints = [];
    const freeMidpoints = [];

    (enrichedLogs || []).forEach((log) => {
      const parts = String(log.date || '').split('-').map(Number);
      if (parts.length !== 3) return;
      // Local calendar day of week: 0=Sun, 6=Sat
      const dow = new Date(parts[0], parts[1] - 1, parts[2]).getDay();
      const sleepStart = log.bedMin + (Number(log.sleepLatencyMin) || 0);
      const midpointMin = (sleepStart + log.wakeMin) / 2;
      if (dow === 0 || dow === 6) {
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
        summary: null,
        sri: computeSleepRegularityIndex([]),
        socialJetlag: computeSocialJetlag([]),
        correlations: [],
        factorImpacts: [],
        recommendations: [],
        cutoffGuide: Caffeine.calculateRecommendedCutoff('23:30', typicalDoseMg, halfLifeHours, Caffeine.SAFE_BEDTIME_RESIDUAL_MG),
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

    // IMPORTANT: Compute Pearson r against independent subjective outcome ('subjectiveFeeling' 1..5),
    // NOT against 'totalScore', because 'totalScore' algebraically contains duration/caffeine/snoring/factors
    // and would otherwise create mathematical coupling (circular correlation).
    const correlations = [
      {
        id: 'caffeine',
        label: '취침 시 잔존 카페인(mg)',
        outcome: '기상 컨디션(1~5점)',
        r: pearsonCorrelation(residuals, moods),
        direction: 'negative',
        interpretation: ''
      },
      {
        id: 'duration',
        label: '총 수면 시간(시간)',
        outcome: '기상 컨디션(1~5점)',
        r: pearsonCorrelation(durations, moods),
        direction: 'positive',
        interpretation: ''
      },
      {
        id: 'snore',
        label: '수면 중 코골이 횟수',
        outcome: '기상 컨디션(1~5점)',
        r: pearsonCorrelation(snores, moods),
        direction: 'negative',
        interpretation: ''
      },
      {
        id: 'lifestyle',
        label: '취침 전 방해 요인 개수',
        outcome: '기상 컨디션(1~5점)',
        r: pearsonCorrelation(factorCounts, moods),
        direction: 'negative',
        interpretation: ''
      }
    ].map((c) => {
      const absR = Math.abs(c.r);
      let strength = '약한 상관';
      if (absR >= 0.7) strength = '강한 상관';
      else if (absR >= 0.45) strength = '뚜렷한 상관';
      else if (absR >= 0.25) strength = '보통 상관';
      c.interpretation = strength + ' (vs 기상 컨디션)';
      return c;
    });

    const factorImpacts = [];

    const lateCafDays = logs.filter((l) => l.hasLateCaffeine);
    const earlyCafDays = logs.filter((l) => !l.hasLateCaffeine);
    if (lateCafDays.length >= 2 && earlyCafDays.length >= 2) {
      const avgMoodWith = Math.round(mean(lateCafDays.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
      const avgMoodWithout = Math.round(mean(earlyCafDays.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
      const deltaMood = Math.round((avgMoodWith - avgMoodWithout) * 100) / 100;
      const deltaScore =
        Math.round((mean(lateCafDays.map((l) => l.eval.totalScore)) - mean(earlyCafDays.map((l) => l.eval.totalScore))) * 10) / 10;
      const deltaLatency =
        Math.round((mean(lateCafDays.map((l) => l.sleepLatencyMin || 0)) - mean(earlyCafDays.map((l) => l.sleepLatencyMin || 0))) * 10) / 10;
      factorImpacts.push({
        id: 'lateCaffeine',
        label: '오후 4시 이후 카페인 섭취',
        daysWith: lateCafDays.length,
        daysWithout: earlyCafDays.length,
        avgMoodWith,
        avgMoodWithout,
        deltaMood,
        avgWith: Math.round(mean(lateCafDays.map((l) => l.eval.totalScore)) * 10) / 10,
        avgWithout: Math.round(mean(earlyCafDays.map((l) => l.eval.totalScore)) * 10) / 10,
        deltaScore,
        extraNote: deltaLatency > 0 ? '입면 시간 평균 +' + deltaLatency + '분 차이' : ''
      });
    }

    const highSnoreDays = logs.filter((l) => l.audioSummary && l.audioSummary.snoreCount >= 4);
    const quietDays = logs.filter((l) => l.audioSummary && l.audioSummary.snoreCount < 4);
    if (highSnoreDays.length >= 2 && quietDays.length >= 2) {
      const avgMoodWith = Math.round(mean(highSnoreDays.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
      const avgMoodWithout = Math.round(mean(quietDays.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
      const deltaMood = Math.round((avgMoodWith - avgMoodWithout) * 100) / 100;
      const avgWith = Math.round(mean(highSnoreDays.map((l) => l.eval.totalScore)) * 10) / 10;
      const avgWithout = Math.round(mean(quietDays.map((l) => l.eval.totalScore)) * 10) / 10;
      factorImpacts.push({
        id: 'highSnoring',
        label: '코골이 빈번 (4회 이상 감지)',
        daysWith: highSnoreDays.length,
        daysWithout: quietDays.length,
        avgMoodWith,
        avgMoodWithout,
        deltaMood,
        avgWith,
        avgWithout,
        deltaScore: Math.round((avgWith - avgWithout) * 10) / 10,
        extraNote: '야간 음향 안정도 및 기상 컨디션 저하 동반'
      });
    }

    Caffeine.LIFESTYLE_FACTORS.forEach((f) => {
      const withF = logs.filter((l) => (l.lifestyleFactors || []).includes(f.id));
      const withoutF = logs.filter((l) => !(l.lifestyleFactors || []).includes(f.id));
      if (withF.length >= 2 && withoutF.length >= 2) {
        const avgMoodWith = Math.round(mean(withF.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
        const avgMoodWithout = Math.round(mean(withoutF.map((l) => Number(l.subjectiveFeeling) || 3)) * 100) / 100;
        const deltaMood = Math.round((avgMoodWith - avgMoodWithout) * 100) / 100;
        const avgWith = Math.round(mean(withF.map((l) => l.eval.totalScore)) * 10) / 10;
        const avgWithout = Math.round(mean(withoutF.map((l) => l.eval.totalScore)) * 10) / 10;
        factorImpacts.push({
          id: f.id,
          label: f.label,
          daysWith: withF.length,
          daysWithout: withoutF.length,
          avgMoodWith,
          avgMoodWithout,
          deltaMood,
          avgWith,
          avgWithout,
          deltaScore: Math.round((avgWith - avgWithout) * 10) / 10,
          extraNote: f.description
        });
      }
    });

    factorImpacts.sort((a, b) => a.deltaMood - b.deltaMood || a.deltaScore - b.deltaScore);

    const avgBedTimeStr = Caffeine.formatMinutesToHHMM(avgBedMin);
    const cutoffGuide = Caffeine.calculateRecommendedCutoff(
      avgBedTimeStr,
      typicalDoseMg,
      halfLifeHours,
      Caffeine.SAFE_BEDTIME_RESIDUAL_MG
    );
    const gardinerCutoff = Caffeine.getGardinerLiteratureBenchmarks(avgResidualCaffeine, avgBedTimeStr);

    const recommendations = [];

    // 1. Caffeine cutoff (Gardiner et al., 2023)
    const lateImpact = factorImpacts.find((f) => f.id === 'lateCaffeine');
    recommendations.push({
      priority: 'HIGH',
      category: '카페인 관리 · Gardiner 2023',
      title: `내일 카페인 참고 컷오프: ${cutoffGuide.cutoffTime} 이전 (${typicalDoseMg}mg · 취침 ${avgBedTimeStr} · 35mg 기준)`,
      evidence: lateImpact
        ? `오후 4시 이후 섭취일(n=${lateImpact.daysWith})의 평균 기상 컨디션이 ${Math.abs(lateImpact.deltaMood).toFixed(2)}점 낮았고(${lateImpact.avgMoodWith}점 vs ${lateImpact.avgMoodWithout}점), ${lateImpact.extraNote}. 평균 취침(${avgBedTimeStr}) 기준 ${typicalDoseMg}mg 음료는 ${cutoffGuide.cutoffTime} 이전이 35mg 참고 기준이며, Gardiner(2023) 메타분석 기준 표준 커피(107 mg, 8.8h 전)는 ${gardinerCutoff.standard107CutoffTime}, 고용량(217.5 mg, 13.2h 전)은 ${gardinerCutoff.highDose217CutoffTime} 이전이 참고선입니다.`
        : `평균 취침 시각(${avgBedTimeStr})과 반감기(${halfLifeHours}h) 기준 ${typicalDoseMg}mg 음료는 ${cutoffGuide.cutoffTime} 이전에 마쳐야 35mg 참고 기준 이하로 감쇠합니다.`,
      action: `${cutoffGuide.cutoffTime} 이후에는 디카페인 커피(약 10 mg)나 무카페인 음료로 대체해 보세요. (일반 수면 위생 제안)`
    });

    // 2. Snoring + Alcohol REM interaction (Pevernagie 2010 & Gardiner 2025)
    const snoreImpact = factorImpacts.find((f) => f.id === 'highSnoring');
    const alcoholAndSnore = logs.filter(
      (l) =>
        (l.lifestyleFactors || []).includes('alcohol') &&
        l.audioSummary &&
        l.audioSummary.snoreCount >= 4
    );
    if (snoreImpact && snoreImpact.deltaMood < -0.3) {
      recommendations.push({
        priority: 'HIGH',
        category: '음향 · REM 보호 · Gardiner 2025',
        title: '음주와 코골이 동반일 관리 및 수면 습관 점검',
        evidence:
          alcoholAndSnore.length >= 2
            ? `코골이 빈번일(n=${snoreImpact.daysWith})의 평균 기상 컨디션이 ${Math.abs(snoreImpact.deltaMood).toFixed(2)}점 낮았고 음주 동반일이 ${alcoholAndSnore.length}일 확인되었습니다(소표본 참고). 알코올은 입면 단축 체감과 달리 REM 수면 억제 및 후반부 각성·코골이 증가와 연관된 것으로 보고됩니다(Gardiner et al., 2025).`
            : `코골이 잦은 날(n=${snoreImpact.daysWith})의 평균 기상 컨디션이 ${Math.abs(snoreImpact.deltaMood).toFixed(2)}점 낮았습니다(소표본 참고, Pevernagie et al., 2010).`,
        action: '취침 전 음주를 줄이고, 수면 자세(측와위 여부) 등 일반 수면 위생을 점검해 보세요. (의학적 진단 아님)'
      });
    }

    // 3. Top Lifestyle Disruptor (Chung 2020 / Chang 2015 / Stutz 2019 / Okamoto-Mizuno 2012)
    const topLifestyle = factorImpacts.find(
      (f) => f.id !== 'lateCaffeine' && f.id !== 'highSnoring' && f.deltaMood < -0.3
    );
    if (topLifestyle) {
      const fMeta = Caffeine.LIFESTYLE_FACTORS.find((x) => x.id === topLifestyle.id);
      recommendations.push({
        priority: 'MEDIUM',
        category: `취침 전 습관 · ${(fMeta && fMeta.citation) || '수면 위생'}`,
        title: `주요 습관 방해 요인 '${topLifestyle.label}' 줄이기`,
        evidence: `발생일(n=${topLifestyle.daysWith}) 평균 기상 컨디션 ${topLifestyle.avgMoodWith}점으로 미발생일(${topLifestyle.avgMoodWithout}점) 대비 ${topLifestyle.deltaMood.toFixed(2)}점 차이를 보였습니다(소표본 참고).`,
        action:
          topLifestyle.id === 'lateScreen'
            ? 'Chang et al.(2015)은 취침 전 4시간 연속 발광 eBook 노출 시 멜라토닌 지연을 보고했습니다. 취침 전 발광 화면 노출 시간과 밝기를 줄여 보세요. (일반 수면 위생 제안)'
            : topLifestyle.id === 'lateMeal'
            ? 'Chung et al.(2020) 기준 취침 3시간 이내 식사는 야간 각성(WASO) 증가와 연관됩니다. 저녁 식사를 가급적 취침 3시간 전 마무리해 보세요.'
            : topLifestyle.extraNote
      });
    }

    // 4. Circadian Regularity: SRI (Phillips 2017) & Social Jetlag (Wittmann 2006)
    if ((sri.score !== null && sri.score < 88) || (socialJetlag.sjlMin !== null && socialJetlag.sjlMin >= 40) || bedtimeStdMin >= 35) {
      recommendations.push({
        priority: (sri.score !== null && sri.score < 75) || (socialJetlag.sjlMin !== null && socialJetlag.sjlMin >= 60) ? 'HIGH' : 'MEDIUM',
        category: '생체리듬 정합 · Phillips 2017 · Wittmann 2006',
        title: `수면 규칙성(SRI ${sri.score !== null ? sri.score : '--'}) 개선 및 사회적 시차(${socialJetlag.sjlMin !== null ? socialJetlag.sjlMin + '분' : '--'}) 축소`,
        evidence: `현재 SRI는 ${sri.score}점(${sri.label}), 평일 수면 중간점(MSW ${socialJetlag.mswStr})과 주말(MSF ${socialJetlag.msfStr}) 차이는 ${socialJetlag.sjlMin}분입니다. Phillips et al.(2017)은 대학생의 불규칙한 수면이 생체시계 지연 및 학업 성취 저하와 연관된다고 보고했습니다.`,
        action: '주말과 평일의 기상 시각 격차를 줄이고, 기상 후 아침 자연광 노출을 늘리는 일반 수면 위생 습관을 실천해 보세요.'
      });
    }

    return {
      count: logs.length,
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
      cutoffGuide,
      gardinerCutoff,
      recommendations,
      references: EVIDENCE_REFERENCES
    };
  }

  return {
    EVIDENCE_REFERENCES,
    pearsonCorrelation,
    computeSleepRegularityIndex,
    computeSocialJetlag,
    enrichLogs,
    analyzeHistory
  };
});
