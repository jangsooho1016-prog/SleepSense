/**
 * SleepSense - Module 1: Evidence-Based Caffeine Pharmacokinetics & Lifestyle Factor Engine
 * Fact-checked & aligned with peer-reviewed literature and Korean MFDS standards:
 * - 1-Compartment Oral Absorption-Elimination (Bateman) model: Tmax ~45 min (ka = 4.6 h^-1), half-life 3.5 / 5.0 / 7.0 h
 * - Gardiner et al. (2023), Sleep Medicine Reviews:
 *   Pooled meta-analysis (-45m TST, -7% SE, +9m SOL, +12m WASO); regression cutoffs: 107 mg -> 8.8h (32.6 mg), 217.5 mg -> 13.2h (36.0 mg)
 *   35.0 mg reference threshold = rounded value selected between 32.6 mg and 36.0 mg (midpoint 34.3 mg; not weight-adjusted)
 * - Korean MFDS adult daily max: 400 mg; domestic brand nutrition facts for presets
 * - Uniform initial heuristic penalty (-3 pts/factor, cap -14 pts) with explicit study-design evidence tier per factor
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SleepSense = root.SleepSense || {};
    root.SleepSense.Caffeine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Oral absorption rate constant (h^-1) yielding Tmax ~45 min (0.75-0.8h) for 5h half-life (F = 1.0 assumed)
  const ABSORPTION_RATE_KA = 4.6;
  // Heuristic reference threshold (NOT an independent clinical cutoff or weight-adjusted mg/kg limit):
  // Rounded to 35.0 mg between Gardiner (2023) 107mg@8.8h (32.6 mg) and 217.5mg@13.2h (36.0 mg) at t1/2=5h (exact midpoint = 34.3 mg).
  const SAFE_BEDTIME_RESIDUAL_MG = 35.0;
  // Uniform initial heuristic penalty across heterogeneous study designs (to be recalibrated once real logs accumulate)
  const UNIFORM_FACTOR_PENALTY = 3;

  const BEVERAGE_PRESETS = [
    { id: 'americano_1', name: '아메리카노 (1샷)', mg: 75, category: '커피' },
    { id: 'americano_2', name: '아메리카노 (톨/2샷, 355ml)', mg: 150, category: '커피' },
    { id: 'coldbrew', name: '콜드브루 (톨, 355ml)', mg: 155, category: '커피' },
    { id: 'venti_coffee', name: '벤티 / 대용량 커피', mg: 250, category: '커피' },
    { id: 'monster', name: '몬스터 에너지 (355ml)', mg: 100, category: '에너지' },
    { id: 'hot6', name: '핫식스 (250ml)', mg: 60, category: '에너지' },
    { id: 'mix_coffee', name: '믹스커피 (1봉)', mg: 55, category: '커피' },
    { id: 'green_tea', name: '녹차 · 홍차 (티백 1잔)', mg: 40, category: '차' },
    { id: 'cola', name: '콜라 (355ml)', mg: 35, category: '탄산' },
    { id: 'decaf', name: '디카페인 아메리카노 (톨)', mg: 10, category: '저카페인' }
  ];

  const SENSITIVITY_PROFILES = {
    fast: { label: '빠름 · 반감기 3.5시간', halfLifeHours: 3.5 },
    normal: { label: '보통 · 반감기 5.0시간', halfLifeHours: 5.0 },
    slow: { label: '민감 · 반감기 7.0시간', halfLifeHours: 7.0 }
  };

  // Pharmacologic half-life selection guide (CYP1A2 clearance modifiers)
  const HALF_LIFE_GUIDES = [
    {
      id: 'default',
      label: '일반 비흡연 성인',
      recommendedProfile: 'normal',
      halfLifeHours: 5.0,
      note: '건강한 비흡연 성인 평균 반감기(약 5.0h)를 기본값으로 적용합니다.'
    },
    {
      id: 'smoker',
      label: '현재 흡연 중',
      recommendedProfile: 'fast',
      halfLifeHours: 3.5,
      note: '흡연은 간 CYP1A2 효소를 유도해 카페인 제거를 빠르게(약 3~3.5h 경향) 만듭니다.'
    },
    {
      id: 'slow_clearance',
      label: '경구피임약 · 임신 · 고민감',
      recommendedProfile: 'slow',
      halfLifeHours: 7.0,
      note: '경구피임약·임신 또는 평소 소량 카페인에도 민감한 경우 제거가 느려져 보수적 7.0h를 권장합니다.'
    }
  ];

  function suggestHalfLifeProfile(guideId) {
    const found = HALF_LIFE_GUIDES.find((g) => g.id === guideId) || HALF_LIFE_GUIDES[0];
    return {
      guideId: found.id,
      profileKey: found.recommendedProfile,
      halfLifeHours: found.halfLifeHours,
      note: found.note
    };
  }

  // All 7 non-caffeine lifestyle factors use a uniform initial heuristic weight (-3 pts, max -14 pts)
  // because underlying evidence strength ranges from meta-analyses to small inpatient trials, cross-sectional surveys, and reviews.
  const LIFESTYLE_FACTORS = [
    {
      id: 'lateMeal',
      label: '취침 3시간 이내 야식 · 과식',
      penalty: UNIFORM_FACTOR_PENALTY,
      citation: 'Chung 2020',
      evidenceGrade: '횡단 설문',
      description: '대학생 횡단 설문에서 취침 3시간 이내 식사가 야간 각성(WASO) 증가와 연관됨이 보고되었습니다.'
    },
    {
      id: 'alcohol',
      label: '취침 전 음주 (맥주 · 소주 등)',
      penalty: UNIFORM_FACTOR_PENALTY,
      citation: 'Gardiner 2025',
      evidenceGrade: '메타분석',
      description: '입면이 빨라지는 체감과 달리 REM 수면 억제 및 후반부 각성·코골이 증가와 연관된 것으로 보고됩니다.'
    },
    {
      id: 'lateScreen',
      label: '취침 전 1시간 발광 화면 · 스마트폰',
      penalty: UNIFORM_FACTOR_PENALTY,
      citation: 'Chang 2015 (단순화 참고)',
      evidenceGrade: '소규모 실험(n=12)',
      description: 'Chang et al.(2015, 성인 12명 2주 실험)은 취침 전 4시간 연속 발광 eBook 노출 시 멜라토닌 약 1.5시간 지연을 보고했으며, 본 항목은 일상 체크용 단순 참고 항목입니다.'
    },
    {
      id: 'lateExercise',
      label: '취침 1시간 이내 고강도 운동',
      penalty: UNIFORM_FACTOR_PENALTY,
      citation: 'Stutz 2019',
      evidenceGrade: '메타분석',
      description: '중강도 저녁 운동은 유의한 악영향이 없으나, 취침 1시간 이내 고강도 운동은 입면·효율 저하와 연관됩니다.'
    },
    {
      id: 'poorThermal',
      label: '침실 고온 · 다습 환경 (과열)',
      penalty: UNIFORM_FACTOR_PENALTY,
      citation: 'Okamoto-Mizuno 2012',
      evidenceGrade: '문헌 리뷰',
      description: '실생활 침구 조건에서 고온·다습한 침실은 각성 증가 및 서파수면(SWS)·REM 저하와 연관됩니다(한랭 노출은 침구 사용 시 수면 단계 변화가 상대적으로 적음).'
    },
    {
      id: 'highStress',
      label: '높은 스트레스 · 시험 압박',
      penalty: UNIFORM_FACTOR_PENALTY,
      citation: '수면위생 (휴리스틱)',
      evidenceGrade: '휴리스틱',
      description: '교감신경 항진과 각성도 상승으로 얕은 수면과 중간 각성 빈도 증가와 연관될 수 있습니다.'
    },
    {
      id: 'lateNap',
      label: '오후 3시 이후 30분 이상 낮잠',
      penalty: UNIFORM_FACTOR_PENALTY,
      citation: 'Lovato & Lack 2010',
      evidenceGrade: '문헌 리뷰',
      description: '30분 이상 서파수면 진입 낮잠이나 늦은 낮잠은 수면 관성 및 야간 수면 압력 감소와 연관성이 보고됩니다.'
    }
  ];

  function parseTimeToMinutes(hhmm) {
    if (typeof hhmm !== 'string' || !/^\d{1,2}:\d{2}$/.test(hhmm.trim())) {
      throw new Error('Invalid time format, expected HH:MM: ' + hhmm);
    }
    const parts = hhmm.trim().split(':').map(Number);
    const h = parts[0];
    const m = parts[1];
    if (h < 0 || h > 23 || m < 0 || m > 59) {
      throw new Error('Time out of range: ' + hhmm);
    }
    return h * 60 + m;
  }

  function formatMinutesToHHMM(totalMinutes) {
    const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
    const h = Math.floor(normalized / 60);
    const m = normalized % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  function resolveSleepTimeline(bedTimeStr, wakeTimeStr) {
    let bedMin = parseTimeToMinutes(bedTimeStr);
    let wakeMin = parseTimeToMinutes(wakeTimeStr);

    if (bedMin < 12 * 60) {
      bedMin += 1440;
    }
    while (wakeMin <= bedMin) {
      wakeMin += 1440;
    }
    return {
      bedMin,
      wakeMin,
      timeInBedMin: wakeMin - bedMin
    };
  }

  function normalizeIntakeMinute(timeStr) {
    let min = parseTimeToMinutes(timeStr);
    if (min < 5 * 60) {
      min += 1440;
    }
    return min;
  }

  /**
   * 1-Compartment Oral Absorption-Elimination (Bateman) Pharmacokinetic Function.
   * Models realistic oral gastrointestinal absorption (Tmax ~45 min, ka = 4.6 h^-1, F = 1.0)
   * followed by first-order hepatic elimination (ke = ln(2) / halfLifeHours).
   */
  function singleDoseBatemanMg(doseMg, elapsedHours, halfLifeHours) {
    if (doseMg <= 0 || elapsedHours <= 0) return 0;
    const hl = typeof halfLifeHours === 'number' && halfLifeHours > 0 ? halfLifeHours : 5.0;
    const ke = Math.LN2 / hl;
    const ka = ABSORPTION_RATE_KA;
    if (Math.abs(ka - ke) < 1e-6) {
      return doseMg * ke * elapsedHours * Math.exp(-ke * elapsedHours);
    }
    const val = doseMg * (ka / (ka - ke)) * (Math.exp(-ke * elapsedHours) - Math.exp(-ka * elapsedHours));
    return Math.max(0, val);
  }

  function computeResidualCaffeine(intakes, targetMin, halfLifeHours) {
    const hl = typeof halfLifeHours === 'number' && halfLifeHours > 0 ? halfLifeHours : 5.0;
    if (!Array.isArray(intakes) || intakes.length === 0) return 0;

    let total = 0;
    for (let i = 0; i < intakes.length; i++) {
      const item = intakes[i];
      const mg = Number(item.mg) || 0;
      if (mg <= 0) continue;
      const intakeMin =
        typeof item.minute === 'number' ? item.minute : normalizeIntakeMinute(item.time);
      if (targetMin > intakeMin) {
        const elapsedHours = (targetMin - intakeMin) / 60;
        total += singleDoseBatemanMg(mg, elapsedHours, hl);
      }
    }
    return Math.round(total * 10) / 10;
  }

  /**
   * Literature reference from Gardiner et al. (2023), Sleep Medicine Reviews:
   * Reports exact pooled RCT meta-analysis values (-45m TST, -7% SE, +9m SOL, +12m WASO)
   * and exact cutoff times (8.8h for 107 mg standard coffee, 13.2h for 217.5 mg high-dose).
   */
  function getGardinerLiteratureBenchmarks(residualAtBedtime, bedTimeStr) {
    const res = Math.max(0, Number(residualAtBedtime) || 0);
    let bedMin = parseTimeToMinutes(bedTimeStr || '23:30');
    if (bedMin < 12 * 60) bedMin += 1440;

    const standard107CutoffMin = bedMin - Math.round(8.8 * 60); // 8.8h = 528 min
    const highDose217CutoffMin = bedMin - Math.round(13.2 * 60); // 13.2h = 792 min

    let exposureBand = '낮음 (참고 35mg 미만)';
    if (res >= 100) {
      exposureBand = '높음 (메타분석 평균 수준 영향 우려)';
    } else if (res >= SAFE_BEDTIME_RESIDUAL_MG) {
      exposureBand = '주의 (35mg 참고선 초과)';
    }

    return {
      standard107CutoffTime: formatMinutesToHHMM(standard107CutoffMin),
      highDose217CutoffTime: formatMinutesToHHMM(highDose217CutoffMin),
      pooledTstChangeMin: -45,
      pooledSeChangePct: -7.0,
      pooledSolChangeMin: 9,
      pooledWasoChangeMin: 12,
      exposureBand,
      citation: 'Gardiner et al. (2023), Sleep Medicine Reviews'
    };
  }

  function buildCaffeineCurve(intakes, bedTimeStr, wakeTimeStr, halfLifeHours) {
    const hl = typeof halfLifeHours === 'number' && halfLifeHours > 0 ? halfLifeHours : 5.0;
    const timeline = resolveSleepTimeline(bedTimeStr, wakeTimeStr);
    const startMin = 6 * 60;
    const endMin = Math.max(timeline.wakeMin, timeline.bedMin + 360);
    const points = [];

    for (let m = startMin; m <= endMin; m += 15) {
      points.push({
        minute: m,
        label: formatMinutesToHHMM(m),
        mg: computeResidualCaffeine(intakes, m, hl),
        isSleepPeriod: m >= timeline.bedMin && m <= timeline.wakeMin
      });
    }

    const residualAtBedtime = computeResidualCaffeine(intakes, timeline.bedMin, hl);
    const residualAtWake = computeResidualCaffeine(intakes, timeline.wakeMin, hl);
    const totalIntakeMg = (intakes || []).reduce((sum, it) => sum + (Number(it.mg) || 0), 0);
    const peakMg = points.reduce((max, p) => Math.max(max, p.mg), 0);
    const metaBenchmarks = getGardinerLiteratureBenchmarks(residualAtBedtime, bedTimeStr);

    let riskLevel = 'safe';
    let riskLabel = '안정 (35.0 mg 미만)';
    if (residualAtBedtime >= 100) {
      riskLevel = 'high';
      riskLabel = '위험 (100.0 mg 이상 · 깊은 잠 저하 우려)';
    } else if (residualAtBedtime >= SAFE_BEDTIME_RESIDUAL_MG) {
      riskLevel = 'moderate';
      riskLabel = '주의 (35.0~100.0 mg 구간)';
    }

    return {
      points,
      bedMin: timeline.bedMin,
      wakeMin: timeline.wakeMin,
      totalIntakeMg: Math.round(totalIntakeMg),
      peakMg: Math.round(peakMg * 10) / 10,
      residualAtBedtime,
      residualAtWake,
      safeThresholdMg: SAFE_BEDTIME_RESIDUAL_MG,
      riskLevel,
      riskLabel,
      halfLifeHours: hl,
      metaBenchmarks
    };
  }

  function calculateRecommendedCutoff(bedTimeStr, referenceDoseMg, halfLifeHours, targetThresholdMg) {
    const dose = Number(referenceDoseMg) > 0 ? Number(referenceDoseMg) : 150;
    const hl = Number(halfLifeHours) > 0 ? Number(halfLifeHours) : 5.0;
    const threshold = Number(targetThresholdMg) > 0 ? Number(targetThresholdMg) : SAFE_BEDTIME_RESIDUAL_MG;

    let bedMin = parseTimeToMinutes(bedTimeStr);
    if (bedMin < 12 * 60) bedMin += 1440;

    if (dose <= threshold) {
      return {
        cutoffMin: bedMin,
        cutoffTime: formatMinutesToHHMM(bedMin),
        hoursBeforeBed: 0,
        targetThresholdMg: threshold
      };
    }

    const ke = Math.LN2 / hl;
    const tPeak = Math.log(ABSORPTION_RATE_KA / ke) / (ABSORPTION_RATE_KA - ke);
    let lo = tPeak;
    let hi = hl * 8;
    for (let iter = 0; iter < 32; iter++) {
      const mid = (lo + hi) / 2;
      if (singleDoseBatemanMg(dose, mid, hl) > threshold) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    const hoursNeeded = hi;
    const cutoffMin = bedMin - Math.round(hoursNeeded * 60);
    return {
      cutoffMin,
      cutoffTime: formatMinutesToHHMM(cutoffMin),
      hoursBeforeBed: Math.round(hoursNeeded * 10) / 10,
      targetThresholdMg: threshold
    };
  }

  function evaluateLifestyleFactors(selectedIds) {
    const set = new Set(Array.isArray(selectedIds) ? selectedIds : []);
    const active = LIFESTYLE_FACTORS.filter((f) => set.has(f.id));
    const totalPenalty = active.reduce((sum, f) => sum + f.penalty, 0);
    return {
      activeFactors: active,
      count: active.length,
      totalPenalty: Math.min(14, totalPenalty)
    };
  }

  return {
    ABSORPTION_RATE_KA,
    SAFE_BEDTIME_RESIDUAL_MG,
    UNIFORM_FACTOR_PENALTY,
    BEVERAGE_PRESETS,
    SENSITIVITY_PROFILES,
    HALF_LIFE_GUIDES,
    LIFESTYLE_FACTORS,
    suggestHalfLifeProfile,
    parseTimeToMinutes,
    formatMinutesToHHMM,
    resolveSleepTimeline,
    normalizeIntakeMinute,
    singleDoseBatemanMg,
    computeResidualCaffeine,
    getGardinerLiteratureBenchmarks,
    buildCaffeineCurve,
    calculateRecommendedCutoff,
    evaluateLifestyleFactors
  };
});
