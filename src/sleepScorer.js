/**
 * SleepSense - Module 3: Evidence-Based Sleep Quality Scoring Engine
 * Integrates National Sleep Foundation (NSF) clinical sleep continuity thresholds:
 * Ohayon et al. (2017), Sleep Health: SE >= 85%, SOL <= 30 min, WASO <= 20 min.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./caffeine.js'));
  } else {
    root.SleepSense = root.SleepSense || {};
    root.SleepSense.SleepScorer = factory(root.SleepSense.Caffeine);
  }
})(typeof self !== 'undefined' ? self : this, function (Caffeine) {
  'use strict';

  function evaluateSleepSession(session) {
    const timeline = Caffeine.resolveSleepTimeline(session.bedTime, session.wakeTime);
    const sleepLatencyMin = Math.max(0, Number(session.sleepLatencyMin) || 0);
    const awakeDuringNightMin = Math.max(0, Number(session.awakeDuringNightMin) || 0);

    const timeInBedMin = timeline.timeInBedMin;
    const totalSleepMin = Math.max(0, timeInBedMin - sleepLatencyMin - awakeDuringNightMin);
    const totalSleepHours = Math.round((totalSleepMin / 60) * 100) / 100;
    const sleepEfficiency =
      timeInBedMin > 0 ? Math.round((totalSleepMin / timeInBedMin) * 1000) / 10 : 0;

    // National Sleep Foundation (Ohayon et al., 2017) clinical sleep continuity benchmarks
    const nsfChecks = {
      efficiencyPass: sleepEfficiency >= 85.0,
      latencyPass: sleepLatencyMin <= 30,
      wasoPass: awakeDuringNightMin <= 20,
      passedCount:
        (sleepEfficiency >= 85.0 ? 1 : 0) +
        (sleepLatencyMin <= 30 ? 1 : 0) +
        (awakeDuringNightMin <= 20 ? 1 : 0),
      citation: 'Ohayon et al. (2017), Sleep Health (NSF)'
    };

    // 1. Duration Score (0..35): optimal 7.0h ~ 9.0h (420..540 min) per NSF (Hirshkowitz et al., 2015) for young adults (18-25) & adults
    let durationScore = 35;
    if (totalSleepMin < 420) {
      const deficitHours = (420 - totalSleepMin) / 60;
      durationScore = Math.max(0, 35 - deficitHours * 8.5);
    } else if (totalSleepMin > 540) {
      const excessHours = (totalSleepMin - 540) / 60;
      durationScore = Math.max(20, 35 - excessHours * 4.0);
    }
    durationScore = Math.round(durationScore * 10) / 10;

    // 2. Efficiency & Continuity Score (0..25) aligned with NSF thresholds (85% SE, 30m SOL, 20m WASO)
    let efficiencyScore = 25;
    if (sleepEfficiency < 90) {
      efficiencyScore -= (90 - sleepEfficiency) * 0.65;
    }
    if (sleepLatencyMin > 30) {
      efficiencyScore -= Math.min(6, (sleepLatencyMin - 30) * 0.14);
    } else if (sleepLatencyMin > 20) {
      efficiencyScore -= (sleepLatencyMin - 20) * 0.08;
    }
    if (awakeDuringNightMin > 20) {
      efficiencyScore -= Math.min(6, (awakeDuringNightMin - 20) * 0.18);
    } else if (awakeDuringNightMin > 12) {
      efficiencyScore -= (awakeDuringNightMin - 12) * 0.08;
    }
    efficiencyScore = Math.max(0, Math.round(efficiencyScore * 10) / 10);

    // 3. Acoustic Stability Score (0..20)
    const audio = session.audioSummary || null;
    let acousticScore = 15;
    let audioMeasured = false;
    if (audio && audio.measured !== false) {
      audioMeasured = true;
      const snoreCount = Number(audio.snoreCount) || 0;
      const movementCount = Number(audio.movementCount) || 0;
      const ambientCount = Number(audio.ambientCount) || 0;
      const pauseCount = Number(audio.pauseCount) || 0;
      const quietRatio = typeof audio.quietRatio === 'number' ? audio.quietRatio : 95;

      let penalty = 0;
      penalty += Math.min(10, snoreCount * 1.4);
      penalty += Math.min(5, movementCount * 0.9);
      penalty += Math.min(3, ambientCount * 0.7);
      penalty += Math.min(5, pauseCount * 3.0); // >=10s silence-resumption pattern penalty
      if (quietRatio < 85) {
        penalty += Math.min(4, (85 - quietRatio) * 0.15);
      }
      acousticScore = Math.max(0, Math.round((20 - penalty) * 10) / 10);
    }

    // 4. Pre-sleep Hygiene Score (0..20, heuristic composite — not a clinical PSQI score)
    const halfLifeHours = Number(session.halfLifeHours) || 5.0;
    const residualCaffeineMg =
      typeof session.residualCaffeineMg === 'number'
        ? session.residualCaffeineMg
        : Caffeine.computeResidualCaffeine(session.caffeineIntakes || [], timeline.bedMin, halfLifeHours);

    const lifestyleEval = Caffeine.evaluateLifestyleFactors(session.lifestyleFactors || []);

    let caffeinePenalty = 0;
    if (residualCaffeineMg > 35) {
      caffeinePenalty = Math.min(11, ((residualCaffeineMg - 35) / 140) * 11);
    }
    const hygieneScore = Math.max(
      0,
      Math.round((20 - caffeinePenalty - lifestyleEval.totalPenalty * 0.85) * 10) / 10
    );

    const totalScore = Math.max(
      0,
      Math.min(100, Math.round(durationScore + efficiencyScore + acousticScore + hygieneScore))
    );

    let grade = '개선 필요';
    let gradeCode = 'poor';
    if (totalScore >= 85) {
      grade = '최상';
      gradeCode = 'excellent';
    } else if (totalScore >= 70) {
      grade = '양호';
      gradeCode = 'good';
    } else if (totalScore >= 55) {
      grade = '주의';
      gradeCode = 'fair';
    }

    const ratios = [
      { key: 'duration', label: '수면 시간 부족', pct: durationScore / 35 },
      { key: 'efficiency', label: '입면 지연 · 중간 각성 (NSF 연속성)', pct: efficiencyScore / 25 },
      { key: 'acoustic', label: '수면 중 코골이 · 음향 방해', pct: acousticScore / 20 },
      { key: 'hygiene', label: '취침 전 잔존 카페인 · 생활 요인', pct: hygieneScore / 20 }
    ].sort((a, b) => a.pct - b.pct);

    return {
      totalScore,
      grade,
      gradeCode,
      timeInBedMin,
      totalSleepMin,
      totalSleepHours,
      sleepEfficiency,
      residualCaffeineMg: Math.round(residualCaffeineMg * 10) / 10,
      audioMeasured,
      nsfChecks,
      breakdown: {
        duration: { score: durationScore, max: 35 },
        efficiency: { score: efficiencyScore, max: 25 },
        acoustic: { score: acousticScore, max: 20 },
        hygiene: { score: hygieneScore, max: 20 }
      },
      primaryBottleneck: ratios[0].pct < 0.8 ? ratios[0].label : '전반적으로 균형 잡힌 수면',
      lifestylePenalty: lifestyleEval.totalPenalty
    };
  }

  return {
    evaluateSleepSession
  };
});
