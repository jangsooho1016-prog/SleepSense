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
      finding: '24개 대조연구 메타분석: 카페인이 총 수면시간 평균 -45분·효율 -7%·입면 +9분 유발. 107 mg 커피는 8.8시간 전, 217.5 mg 고용량은 13.2시간 전 컷오프 도출.',
      appliedIn: 'Bateman 약동학(Tmax~45m) + 35mg 기준 컷오프 및 문헌 참고 기준선 병기'
    },
    {
      id: 'phillips2017',
      citation: 'Phillips et al. (2017)',
      journal: 'Scientific Reports',
      finding: 'SRI = -100 + 200·P(24h 동일 상태 확률) 정의. 대학생 불규칙 수면군은 생체시계 약 3시간 지연 및 학업 성취(r=0.37) 저하.',
      appliedIn: '1분 에폭(M=1440) 이진 벡터 기반 원수식(-100+200P) SRI 산출'
    },
    {
      id: 'wittmann2006',
      citation: 'Wittmann et al. (2006)',
      journal: 'Chronobiology International',
      finding: '평일(MSW)과 주말(MSF) 수면 중간점 차이인 사회적 시차(SJL) 정의. 생체·사회 시간 불일치가 피로와 각성제 의존을 높임.',
      appliedIn: '요일별 평일/주말 자동 구분을 통한 MSW·MSF·SJL 계산 및 처방'
    },
    {
      id: 'hirshkowitz_ohayon',
      citation: 'Hirshkowitz (2015) · Ohayon (2017)',
      journal: 'Sleep Health (NSF)',
      finding: '미국수면재단(NSF) 청년(18~25세)·성인 권장 수면 7~9시간 및 양질의 연속성 기준: 효율 ≥85%, 입면 ≤30분, WASO ≤20분.',
      appliedIn: '7.0~9.0h 수면시간 기준 및 대시보드 NSF 3대 연속성 자동 판정'
    },
    {
      id: 'pevernagie2010',
      citation: 'Pevernagie et al. (2010)',
      journal: 'Sleep Medicine Reviews',
      finding: '구개형 코골이는 500Hz 미만 조화음, 비구개/협착형은 500Hz 이상 광대역 성분을 동반. 무호흡(기류 중단 ≥10s) 평가 시 음향만으로는 진단 불가.',
      appliedIn: 'DSP v2.1 dBFS/SNR 분리, 구개/혼합형 분류 및 10초+ 중단-재개 참고 패턴'
    },
    {
      id: 'gardiner2025',
      citation: 'Gardiner et al. (2025) · Ebrahim (2013)',
      journal: 'Sleep Medicine Reviews',
      finding: '음주는 입면을 앞당기는 착시와 달리 REM 수면 진입 지연·비율 감소 및 수면 후반부 각성·코골이를 악화.',
      appliedIn: '생활 요인 음주 반영 및 음주+코골이 교차 경고 코칭'
    },
    {
      id: 'chang2015',
      citation: 'Chang et al. (2015)',
      journal: 'PNAS',
      finding: '취침 전 발광 전자기기(블루라이트) 사용 시 내인성 멜라토닌 리듬이 약 1.5시간 지연되고 다음날 각성도가 저하.',
      appliedIn: '발광 화면 요인 모델링 및 취침 전 화면 제한 행동 처방'
    },
    {
      id: 'stutz_chung_okamoto_lovato',
      citation: 'Stutz (2019) · Chung (2020) · Okamoto-Mizuno (2012) · Lovato (2010)',
      journal: 'Sports Med · IJERPH · J Physiol Anthropol · Prog Brain Res',
      finding: '고강도 운동은 취침 1h 이내만 방해, 식사는 3h 이내 WASO 증가, 침실 적정 18~20°C 이탈 시 SWS·REM 저하, 30분+ 낮잠은 수면 관성 유발.',
      appliedIn: '7종 생활·환경 요인 시간/온도 기준 정교화'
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

    let label = '불규칙 (생체시계 지연 위험)';
    let level = 'poor';
    if (score >= 86) {
      label = '규칙적';
      level = 'excellent';
    } else if (score >= 75) {
      label = '양호 (주말 변동 존재)';
      level = 'good';
    } else if (score >= 60) {
      label = '보통 · 변동성 주의';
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
    const durations = logs.map((l) => l.eval.totalSleepHours);
    const efficiencies = logs.map((l) => l.eval.sleepEfficiency);
    const residuals = logs.map((l) => l.eval.residualCaffeineMg);
    const latencies = logs.map((l) => Number(l.sleepLatencyMin) || 0);
    const snores = logs.map((l) => (l.audioSummary ? Number(l.audioSummary.snoreCount) || 0 : 0));
    const bedMins = logs.map((l) => l.bedMin);
    const factorCounts = logs.map((l) => (l.lifestyleFactors || []).length);

    const avgScore = Math.round(mean(scores) * 10) / 10;
    const avgSleepHours = Math.round(mean(durations) * 100) / 100;
    const avgEfficiency = Math.round(mean(efficiencies) * 10) / 10;
    const avgResidualCaffeine = Math.round(mean(residuals) * 10) / 10;
    const avgBedMin = Math.round(mean(bedMins));
    const bedtimeStdMin = Math.round(stdDev(bedMins));
    const nsfAllPassDays = logs.filter((l) => l.eval.nsfChecks.passedCount === 3).length;

    const sri = computeSleepRegularityIndex(logs);
    const socialJetlag = computeSocialJetlag(logs);

    const correlations = [
      {
        id: 'caffeine',
        label: '취침 시 잔존 카페인(mg)',
        r: pearsonCorrelation(residuals, scores),
        direction: 'negative',
        interpretation: ''
      },
      {
        id: 'duration',
        label: '총 수면 시간(시간)',
        r: pearsonCorrelation(durations, scores),
        direction: 'positive',
        interpretation: ''
      },
      {
        id: 'snore',
        label: '수면 중 코골이 횟수',
        r: pearsonCorrelation(snores, scores),
        direction: 'negative',
        interpretation: ''
      },
      {
        id: 'lifestyle',
        label: '취침 전 방해 요인 개수',
        r: pearsonCorrelation(factorCounts, scores),
        direction: 'negative',
        interpretation: ''
      }
    ].map((c) => {
      const absR = Math.abs(c.r);
      let strength = '약한 상관';
      if (absR >= 0.7) strength = '매우 강한 상관';
      else if (absR >= 0.45) strength = '뚜렷한 상관';
      else if (absR >= 0.25) strength = '보통 상관';
      c.interpretation = strength + ' (r = ' + (c.r >= 0 ? '+' : '') + c.r.toFixed(2) + ')';
      return c;
    });

    const factorImpacts = [];

    const lateCafDays = logs.filter((l) => l.hasLateCaffeine);
    const earlyCafDays = logs.filter((l) => !l.hasLateCaffeine);
    if (lateCafDays.length >= 2 && earlyCafDays.length >= 2) {
      const deltaScore =
        Math.round((mean(lateCafDays.map((l) => l.eval.totalScore)) - mean(earlyCafDays.map((l) => l.eval.totalScore))) * 10) / 10;
      const deltaLatency =
        Math.round((mean(lateCafDays.map((l) => l.sleepLatencyMin || 0)) - mean(earlyCafDays.map((l) => l.sleepLatencyMin || 0))) * 10) / 10;
      factorImpacts.push({
        id: 'lateCaffeine',
        label: '오후 4시 이후 카페인 섭취',
        daysWith: lateCafDays.length,
        daysWithout: earlyCafDays.length,
        avgWith: Math.round(mean(lateCafDays.map((l) => l.eval.totalScore)) * 10) / 10,
        avgWithout: Math.round(mean(earlyCafDays.map((l) => l.eval.totalScore)) * 10) / 10,
        deltaScore,
        extraNote: deltaLatency > 0 ? '입면 시간 평균 +' + deltaLatency + '분 지연' : ''
      });
    }

    const highSnoreDays = logs.filter((l) => l.audioSummary && l.audioSummary.snoreCount >= 4);
    const quietDays = logs.filter((l) => l.audioSummary && l.audioSummary.snoreCount < 4);
    if (highSnoreDays.length >= 2 && quietDays.length >= 2) {
      const avgWith = Math.round(mean(highSnoreDays.map((l) => l.eval.totalScore)) * 10) / 10;
      const avgWithout = Math.round(mean(quietDays.map((l) => l.eval.totalScore)) * 10) / 10;
      factorImpacts.push({
        id: 'highSnoring',
        label: '코골이 빈번 (4회 이상 감지)',
        daysWith: highSnoreDays.length,
        daysWithout: quietDays.length,
        avgWith,
        avgWithout,
        deltaScore: Math.round((avgWith - avgWithout) * 10) / 10,
        extraNote: '음향 안정도 및 수면 연속성 저하 동반'
      });
    }

    Caffeine.LIFESTYLE_FACTORS.forEach((f) => {
      const withF = logs.filter((l) => (l.lifestyleFactors || []).includes(f.id));
      const withoutF = logs.filter((l) => !(l.lifestyleFactors || []).includes(f.id));
      if (withF.length >= 2 && withoutF.length >= 2) {
        const avgWith = Math.round(mean(withF.map((l) => l.eval.totalScore)) * 10) / 10;
        const avgWithout = Math.round(mean(withoutF.map((l) => l.eval.totalScore)) * 10) / 10;
        factorImpacts.push({
          id: f.id,
          label: f.label,
          daysWith: withF.length,
          daysWithout: withoutF.length,
          avgWith,
          avgWithout,
          deltaScore: Math.round((avgWith - avgWithout) * 10) / 10,
          extraNote: f.description
        });
      }
    });

    factorImpacts.sort((a, b) => a.deltaScore - b.deltaScore);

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
      title: `내일 카페인 컷오프: ${cutoffGuide.cutoffTime} 이전으로 제한 (35mg 기준)`,
      evidence: lateImpact
        ? `오후 4시 이후 카페인 섭취일(${lateImpact.daysWith}일)의 평균 점수가 ${Math.abs(lateImpact.deltaScore)}점 낮았고(${lateImpact.avgWith}점 vs ${lateImpact.avgWithout}점), ${lateImpact.extraNote}. Gardiner et al.(2023) 메타분석 기준 표준 커피(107 mg)는 취침 8.8시간 전(${gardinerCutoff.standard107CutoffTime}), 고용량(217.5 mg)은 13.2시간 전(${gardinerCutoff.highDose217CutoffTime}) 이전이 권장됩니다.`
        : `평균 취침 시각(${avgBedTimeStr})과 반감기(${halfLifeHours}h) 기준 ${typicalDoseMg}mg 음료는 ${cutoffGuide.cutoffTime} 이전에 마쳐야 35mg 이하로 감쇠합니다.`,
      action: `${cutoffGuide.cutoffTime} 이후에는 디카페인 커피(약 10 mg)나 보리차·루이보스 같은 무카페인 음료로 전환해 보세요.`
    });

    // 2. Snoring + Alcohol REM interaction (Pevernagie 2010 & Gardiner 2025)
    const snoreImpact = factorImpacts.find((f) => f.id === 'highSnoring');
    const alcoholAndSnore = logs.filter(
      (l) =>
        (l.lifestyleFactors || []).includes('alcohol') &&
        l.audioSummary &&
        l.audioSummary.snoreCount >= 4
    );
    if (snoreImpact && snoreImpact.deltaScore < -4) {
      recommendations.push({
        priority: 'HIGH',
        category: '음향 · REM 보호 · Gardiner 2025',
        title: '음주와 코골이 동반 악화 차단 및 수면 자세 교정',
        evidence:
          alcoholAndSnore.length >= 2
            ? `코골이 빈번일의 평균 점수가 ${Math.abs(snoreImpact.deltaScore)}점 하락했고 음주 동반일이 ${alcoholAndSnore.length}일 확인되었습니다. 알코올은 입면을 앞당기는 듯 보이나 REM 수면을 억제하고 후반부 각성·코골이를 악화시킵니다(Gardiner et al., 2025).`
            : `코골이 잦은 날(${snoreImpact.daysWith}일)의 평균 점수가 ${Math.abs(snoreImpact.deltaScore)}점 낮았습니다(Pevernagie et al., 2010).`,
        action: '취침 3시간 전 금주를 지키고, 옆으로 누워 자는 자세(측와위)와 기도 압박을 줄이는 베개 높이를 점검하세요.'
      });
    }

    // 3. Top Lifestyle Disruptor (Chung 2020 / Chang 2015 / Stutz 2019 / Okamoto-Mizuno 2012)
    const topLifestyle = factorImpacts.find(
      (f) => f.id !== 'lateCaffeine' && f.id !== 'highSnoring' && f.deltaScore < -3
    );
    if (topLifestyle) {
      const fMeta = Caffeine.LIFESTYLE_FACTORS.find((x) => x.id === topLifestyle.id);
      recommendations.push({
        priority: 'MEDIUM',
        category: `취침 전 습관 · ${(fMeta && fMeta.citation) || '수면 위생'}`,
        title: `최대 습관 방해 요인 '${topLifestyle.label}' 줄이기`,
        evidence: `발생일(${topLifestyle.daysWith}일) 평균 ${topLifestyle.avgWith}점으로 미발생일(${topLifestyle.avgWithout}점) 대비 ${topLifestyle.deltaScore}점 차이가 났습니다.`,
        action:
          topLifestyle.id === 'lateScreen'
            ? 'Chang et al.(2015) 기준 발광 화면은 멜라토닌을 약 1.5시간 지연시킵니다. 취침 1시간 전 화면 밝기를 낮추고 침대 밖 충전기를 사용해 보세요.'
            : topLifestyle.id === 'lateMeal'
            ? 'Chung et al.(2020) 기준 취침 3시간 이내 식사는 야간 각성(WASO)을 늘립니다. 저녁 식사를 최소 3시간 전 마무리해 보세요.'
            : topLifestyle.extraNote
      });
    }

    // 4. Circadian Regularity: SRI (Phillips 2017) & Social Jetlag (Wittmann 2006)
    if ((sri.score !== null && sri.score < 88) || (socialJetlag.sjlMin !== null && socialJetlag.sjlMin >= 40) || bedtimeStdMin >= 35) {
      recommendations.push({
        priority: (sri.score !== null && sri.score < 75) || (socialJetlag.sjlMin !== null && socialJetlag.sjlMin >= 60) ? 'HIGH' : 'MEDIUM',
        category: '생체리듬 정합 · Phillips 2017 · Wittmann 2006',
        title: `수면 규칙성(SRI ${sri.score !== null ? sri.score : '--'}) 개선 및 사회적 시차(${socialJetlag.sjlMin !== null ? socialJetlag.sjlMin + '분' : '--'}) 축소`,
        evidence: `현재 SRI는 ${sri.score}점(${sri.label}), 평일 수면 중간점(MSW ${socialJetlag.mswStr})과 주말(MSF ${socialJetlag.msfStr}) 차이는 ${socialJetlag.sjlMin}분입니다. Phillips et al.(2017)은 대학생의 불규칙한 수면이 생체시계를 지연시키고 학업 성취를 낮춘다고 보고했습니다.`,
        action: '주말에도 평일 기상 시각과의 차이를 45분 이내로 유지하고, 기상 직후 15분 이상 자연광을 쬐어 생체시계를 고정하세요.'
      });
    }

    return {
      count: logs.length,
      enrichedLogs: logs,
      summary: {
        avgScore,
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
