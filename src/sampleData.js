/**
 * SleepSense - Synthetic 14-Day University Student Demonstration Dataset
 * NOTE: This is a built-in synthetic demo dataset for functional demonstration and UI preview
 * (NOT real human participant measurements).
 *
 * Date convention: `date` is the evening the night STARTS (the day of that day's caffeine and habits).
 * A log dated Friday therefore covers Friday night -> Saturday morning (a free night for Social Jetlag).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SleepSense = root.SleepSense || {};
    root.SleepSense.SampleData = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SAMPLE_LOGS = [
    {
      id: 'log-2026-11-24',
      date: '2026-11-24',
      bedTime: '23:30',
      wakeTime: '07:10',
      sleepLatencyMin: 12,
      awakeDuringNightMin: 5,
      subjectiveFeeling: 5,
      caffeineIntakes: [{ name: '아메리카노 (1샷)', time: '09:30', mg: 75 }],
      lifestyleFactors: [],
      audioSummary: { measured: true, snoreCount: 0, movementCount: 1, ambientCount: 0, quietRatio: 98.2, noiseFloorDb: -45.5 },
      note: '오전 커피 1잔만 마시고 일찍 취침. 매우 개운함.'
    },
    {
      id: 'log-2026-11-25',
      date: '2026-11-25',
      bedTime: '00:45',
      wakeTime: '07:20',
      sleepLatencyMin: 34,
      awakeDuringNightMin: 18,
      subjectiveFeeling: 2,
      caffeineIntakes: [
        { name: '아메리카노 (톨/2샷, 355ml)', time: '10:00', mg: 150 },
        { name: '몬스터 에너지 (355ml)', time: '18:30', mg: 100 }
      ],
      lifestyleFactors: ['lateScreen', 'highStress'],
      audioSummary: { measured: true, snoreCount: 2, movementCount: 4, ambientCount: 1, quietRatio: 89.4, noiseFloorDb: -43.2 },
      note: '과제 마감 때문에 저녁에 에너지드링크 섭취. 누워도 잠이 안 옴.'
    },
    {
      id: 'log-2026-11-26',
      date: '2026-11-26',
      bedTime: '01:10',
      wakeTime: '07:15',
      sleepLatencyMin: 15,
      awakeDuringNightMin: 26,
      subjectiveFeeling: 2,
      caffeineIntakes: [
        { name: '아메리카노 (2샷/톨)', time: '13:00', mg: 150 },
        { name: '콜라 (355ml)', time: '20:00', mg: 35 }
      ],
      lifestyleFactors: ['alcohol', 'lateMeal'],
      audioSummary: { measured: true, snoreCount: 7, movementCount: 3, ambientCount: 1, quietRatio: 79.8, noiseFloorDb: -42.0 },
      note: '동아리 회식 후 음주·야식. 바로 곯아떨어졌으나 새벽에 목이 마르고 코골이 심함.'
    },
    {
      id: 'log-2026-11-27',
      date: '2026-11-27',
      bedTime: '01:15',
      wakeTime: '09:35',
      sleepLatencyMin: 14,
      awakeDuringNightMin: 8,
      subjectiveFeeling: 4,
      caffeineIntakes: [{ name: '녹차 · 홍차 (티백 1잔)', time: '14:00', mg: 40 }],
      lifestyleFactors: ['lateScreen'],
      audioSummary: { measured: true, snoreCount: 1, movementCount: 2, ambientCount: 0, quietRatio: 95.6, noiseFloorDb: -45.1 },
      note: '금요일 밤 늦게 자고 토요일 늦잠 보충 수면. 총 시간은 충분하나 주말 취침 리듬이 뒤로 밀림.'
    },
    {
      id: 'log-2026-11-28',
      date: '2026-11-28',
      bedTime: '01:05',
      wakeTime: '09:15',
      sleepLatencyMin: 12,
      awakeDuringNightMin: 6,
      subjectiveFeeling: 4,
      caffeineIntakes: [{ name: '아메리카노 (1샷)', time: '11:00', mg: 75 }],
      lifestyleFactors: [],
      audioSummary: { measured: true, snoreCount: 0, movementCount: 1, ambientCount: 0, quietRatio: 98.7, noiseFloorDb: -46.0 },
      note: '토요일 밤 늦게 자고 일요일 늦은 기상. 개운하지만 월요일 아침 시차 피로 우려.'
    },
    {
      id: 'log-2026-11-29',
      date: '2026-11-29',
      bedTime: '00:30',
      wakeTime: '07:00',
      sleepLatencyMin: 38,
      awakeDuringNightMin: 15,
      subjectiveFeeling: 2,
      caffeineIntakes: [
        { name: '아메리카노 (2샷/톨)', time: '09:00', mg: 150 },
        { name: '아메리카노 (2샷/톨)', time: '17:30', mg: 150 }
      ],
      lifestyleFactors: ['lateMeal', 'lateScreen', 'highStress'],
      audioSummary: { measured: true, snoreCount: 2, movementCount: 3, ambientCount: 1, quietRatio: 91.0, noiseFloorDb: -44.0 },
      note: '일요일 오후 5시 반 커피 + 야식 후 뒤척임.'
    },
    {
      id: 'log-2026-11-30',
      date: '2026-11-30',
      bedTime: '23:45',
      wakeTime: '07:15',
      sleepLatencyMin: 18,
      awakeDuringNightMin: 10,
      subjectiveFeeling: 4,
      caffeineIntakes: [{ name: '아메리카노 (2샷/톨)', time: '12:30', mg: 150 }],
      lifestyleFactors: [],
      audioSummary: { measured: true, snoreCount: 1, movementCount: 2, ambientCount: 0, quietRatio: 95.1, noiseFloorDb: -44.8 },
      note: '점심 직후 커피까지만 마심. 무난하게 숙면.'
    },
    {
      id: 'log-2026-12-01',
      date: '2026-12-01',
      bedTime: '01:30',
      wakeTime: '07:10',
      sleepLatencyMin: 42,
      awakeDuringNightMin: 22,
      subjectiveFeeling: 1,
      caffeineIntakes: [
        { name: '콜드브루 (톨, 355ml)', time: '14:00', mg: 155 },
        { name: '몬스터 에너지 (355ml)', time: '19:30', mg: 100 }
      ],
      lifestyleFactors: ['lateMeal', 'lateScreen', 'highStress', 'poorThermal'],
      audioSummary: { measured: true, snoreCount: 5, movementCount: 5, ambientCount: 2, quietRatio: 82.3, noiseFloorDb: -41.5 },
      note: '기말 프로젝트 준비 밤샘 직전. 고카페인+야식으로 최악의 컨디션.'
    },
    {
      id: 'log-2026-12-02',
      date: '2026-12-02',
      bedTime: '23:40',
      wakeTime: '07:30',
      sleepLatencyMin: 16,
      awakeDuringNightMin: 8,
      subjectiveFeeling: 4,
      caffeineIntakes: [{ name: '카페라떼 (1샷)', time: '10:30', mg: 75 }],
      lifestyleFactors: ['lateNap'],
      audioSummary: { measured: true, snoreCount: 1, movementCount: 2, ambientCount: 0, quietRatio: 94.8, noiseFloorDb: -45.2 },
      note: '전날 피로로 낮잠 조금 잤지만 카페인 줄여 괜찮게 잠듦.'
    },
    {
      id: 'log-2026-12-03',
      date: '2026-12-03',
      bedTime: '01:00',
      wakeTime: '07:45',
      sleepLatencyMin: 14,
      awakeDuringNightMin: 24,
      subjectiveFeeling: 2,
      caffeineIntakes: [{ name: '아메리카노 (톨/2샷, 355ml)', time: '13:30', mg: 150 }],
      lifestyleFactors: ['alcohol'],
      audioSummary: { measured: true, snoreCount: 6, movementCount: 4, ambientCount: 1, quietRatio: 81.2, noiseFloorDb: -43.0 },
      note: '목요일 저녁 술자리. 코골이 증가 및 새벽 각성.'
    },
    {
      id: 'log-2026-12-04',
      date: '2026-12-04',
      bedTime: '01:20',
      wakeTime: '09:30',
      sleepLatencyMin: 11,
      awakeDuringNightMin: 5,
      subjectiveFeeling: 5,
      caffeineIntakes: [{ name: '디카페인 아메리카노 (톨)', time: '16:00', mg: 10 }],
      lifestyleFactors: [],
      audioSummary: { measured: true, snoreCount: 0, movementCount: 1, ambientCount: 0, quietRatio: 98.4, noiseFloorDb: -46.2 },
      note: '금요일 디카페인 대체 테스트. 입면 빠르나 주말 늦은 기상.'
    },
    {
      id: 'log-2026-12-05',
      date: '2026-12-05',
      bedTime: '01:30',
      wakeTime: '09:10',
      sleepLatencyMin: 30,
      awakeDuringNightMin: 14,
      subjectiveFeeling: 3,
      caffeineIntakes: [
        { name: '아메리카노 (1샷)', time: '11:00', mg: 75 },
        { name: '몬스터 에너지 (355ml)', time: '17:00', mg: 100 }
      ],
      lifestyleFactors: ['lateScreen', 'lateExercise', 'poorThermal'],
      audioSummary: { measured: true, snoreCount: 2, movementCount: 3, ambientCount: 0, quietRatio: 91.5, noiseFloorDb: -44.6 },
      note: '밤 11시 고강도 운동 + 난방 과열로 침실 고온.'
    },
    {
      id: 'log-2026-12-06',
      date: '2026-12-06',
      bedTime: '23:25',
      wakeTime: '07:15',
      sleepLatencyMin: 12,
      awakeDuringNightMin: 6,
      subjectiveFeeling: 5,
      caffeineIntakes: [{ name: '아메리카노 (2샷/톨)', time: '11:30', mg: 150 }],
      lifestyleFactors: [],
      audioSummary: { measured: true, snoreCount: 1, movementCount: 1, ambientCount: 0, quietRatio: 97.1, noiseFloorDb: -45.8 },
      note: '오후 3시 컷오프 준수 + 취침 전 스마트폰 제한 성공.'
    },
    {
      id: 'log-2026-12-07',
      date: '2026-12-07',
      bedTime: '00:15',
      wakeTime: '07:05',
      sleepLatencyMin: 28,
      awakeDuringNightMin: 12,
      subjectiveFeeling: 3,
      caffeineIntakes: [
        { name: '아메리카노 (2샷/톨)', time: '10:00', mg: 150 },
        { name: '믹스커피 (1봉)', time: '16:30', mg: 55 }
      ],
      lifestyleFactors: ['lateMeal', 'lateScreen', 'highStress'],
      audioSummary: { measured: true, snoreCount: 3, movementCount: 2, ambientCount: 1, quietRatio: 90.2, noiseFloorDb: -43.9 },
      note: '최종 제출 준비로 야식과 스트레스. 오후 믹스커피 잔존 확인.'
    }
  ];

  return {
    SAMPLE_LOGS
  };
});
