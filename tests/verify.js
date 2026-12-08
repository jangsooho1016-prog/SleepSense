/**
 * SleepSense - Automated Regression & Multi-Level DSP Sweep Suite (18 Tests)
 * NOTE: Automated tests verify code-specification consistency & regression behavior on synthetic inputs;
 * they do NOT constitute independent clinical validation.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const Caffeine = require('../src/caffeine.js');
const AudioAnalyzer = require('../src/audioAnalyzer.js');
const SleepScorer = require('../src/sleepScorer.js');
const Insights = require('../src/insights.js');
const SampleData = require('../src/sampleData.js');

const results = {
  executedAt: new Date().toISOString(),
  tests: [],
  audioBenchmark: [],
  noiseSweep: [],
  historySummary: null
};

function runTest(name, fn) {
  try {
    const detail = fn();
    results.tests.push({ name, status: 'PASS', detail: detail || 'OK' });
    console.log(`[PASS] ${name}${detail ? ' -> ' + detail : ''}`);
  } catch (err) {
    results.tests.push({ name, status: 'FAIL', error: err.message });
    console.error(`[FAIL] ${name}: ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('=== SleepSense Automated Verification & Sweep Suite (18 Tests) ===\n');

// 1. Bateman 1-Compartment Oral PK & Korean Presets
runTest('Bateman PK oral absorption peaks around Tmax ~45-48 min (D=150mg, t1/2=5.0h, F=1.0, ka=4.6)', () => {
  const at0 = Caffeine.singleDoseBatemanMg(150, 0, 5.0);
  const at15m = Caffeine.singleDoseBatemanMg(150, 0.25, 5.0);
  const at45m = Caffeine.singleDoseBatemanMg(150, 0.75, 5.0);
  const at5h = Caffeine.singleDoseBatemanMg(150, 5.0, 5.0);
  assert.strictEqual(at0, 0);
  assert.ok(at45m > at15m && at45m > at5h);
  assert.ok(at5h >= 75 && at5h <= 79, `Expected ~77.3mg at 5h with absorption lag, got ${at5h.toFixed(1)}`);
  return `D=150mg, t1/2=5h -> t=0:${at0.toFixed(1)}mg, t=15m:${at15m.toFixed(1)}mg, t=45m(peak):${at45m.toFixed(1)}mg, t=5h:${at5h.toFixed(1)}mg`;
});

runTest('Cross-midnight bedtime timeline & residual caffeine (01:30 bedtime)', () => {
  const tl = Caffeine.resolveSleepTimeline('01:30', '07:10');
  assert.strictEqual(tl.timeInBedMin, 340);
  const intakes = [
    { time: '14:00', mg: 155 },
    { time: '19:30', mg: 100 }
  ];
  const actual = Caffeine.computeResidualCaffeine(intakes, tl.bedMin, 5.0);
  assert.ok(actual > 70 && actual < 85, `Expected ~77.4mg, got ${actual}`);
  return `timeInBed=${tl.timeInBedMin}m, bedtimeResidual=${actual} mg`;
});

runTest('Gardiner (2023) exact benchmarks: 8.8h (107mg) & 13.2h (217.5mg) cutoffs', () => {
  const bm = Caffeine.getGardinerLiteratureBenchmarks(60, '23:30');
  assert.strictEqual(bm.standard107CutoffTime, '14:42'); // 23:30 - 8h 48m
  assert.strictEqual(bm.highDose217CutoffTime, '10:18'); // 23:30 - 13h 12m
  assert.strictEqual(bm.pooledTstChangeMin, -45);
  assert.strictEqual(bm.pooledSeChangePct, -7.0);
  return `107mg(8.8h)=${bm.standard107CutoffTime}, 217.5mg(13.2h)=${bm.highDose217CutoffTime}`;
});

runTest('Bateman 35mg reference consistency (midpoint of Gardiner 107mg@8.8h & 217.5mg@13.2h; internal check)', () => {
  const res107at88 = Caffeine.singleDoseBatemanMg(107, 8.8, 5.0);
  const res217at132 = Caffeine.singleDoseBatemanMg(217.5, 13.2, 5.0);
  const cutoff107 = Caffeine.calculateRecommendedCutoff('23:30', 107, 5.0, 35);
  assert.ok(res107at88 >= 31 && res107at88 <= 35);
  assert.ok(res217at132 >= 34 && res217at132 <= 38);
  assert.ok(cutoff107.hoursBeforeBed >= 8.0 && cutoff107.hoursBeforeBed <= 9.0, `Got ${cutoff107.hoursBeforeBed}h`);
  return `107mg@8.8h=${res107at88.toFixed(1)}mg, 217.5mg@13.2h=${res217at132.toFixed(1)}mg -> 35mg cutoff=${cutoff107.hoursBeforeBed}h (${cutoff107.cutoffTime} for 23:30 bed)`;
});

runTest('Korean MFDS / brand beverage presets reflect official domestic caffeine contents', () => {
  const map = Object.fromEntries(Caffeine.BEVERAGE_PRESETS.map((b) => [b.id, b.mg]));
  assert.strictEqual(map.americano_2, 150);
  assert.strictEqual(map.coldbrew, 155);
  assert.strictEqual(map.monster, 100);
  assert.strictEqual(map.hot6, 60);
  assert.strictEqual(map.decaf, 10);
  return `americano=150, coldbrew=155, monster=100, hot6=60, decaf=10`;
});

// 2. WAV Round-Trip Test
runTest('WAV PCM16 encode/decode round-trip matches sample rate & duration', () => {
  const gen = AudioAnalyzer.generateSyntheticScenario('snoring', 30);
  const wav = AudioAnalyzer.encodeWavPCM16(gen.samples, gen.sampleRate);
  const dec = AudioAnalyzer.decodeWavPCM16(wav);
  assert.strictEqual(dec.sampleRate, 8000);
  assert.strictEqual(dec.samples.length, gen.samples.length);
  return `decoded ${dec.samples.length} samples @ ${dec.sampleRate} Hz`;
});

// 3. Audio DSP v1 vs v2.1 Benchmark (dBFS / SNR)
console.log('\n--- Audio DSP v1 vs v2.1 Benchmark (dBFS / SNR) ---');
const scenarioSpecs = [
  { key: 'quiet', dur: 30 },
  { key: 'snoring', dur: 30 },
  { key: 'fan_noise', dur: 30 },
  { key: 'restless', dur: 30 },
  { key: 'apnea_pause', dur: 40 }
];
for (const sc of scenarioSpecs) {
  const wavPath = path.join(__dirname, '..', 'samples', `sample_${sc.key}_night.wav`);
  const gen = AudioAnalyzer.generateSyntheticScenario(sc.key, sc.dur);
  let samples = gen.samples;
  let sampleRate = gen.sampleRate;
  if (fs.existsSync(wavPath)) {
    const dec = AudioAnalyzer.decodeWavPCM16(fs.readFileSync(wavPath));
    samples = dec.samples;
    sampleRate = dec.sampleRate;
  }

  const analysis = AudioAnalyzer.analyzeSamples(samples, sampleRate);
  const row = {
    scenario: sc.key,
    label: gen.groundTruth.label,
    groundTruth: {
      snores: gen.groundTruth.snores,
      movements: gen.groundTruth.movements,
      ambient: gen.groundTruth.ambient,
      pauses: gen.groundTruth.pauses || 0
    },
    v1: {
      detectedCount: analysis.v1.snoreCount,
      flaggedFrameRatioPct: analysis.v1.flaggedFrameRatio,
      quietRatioPct: analysis.v1.quietRatio
    },
    v2: {
      noiseFloorDbfs: analysis.v2.noiseFloorDb,
      snoreCount: analysis.v2.snoreCount,
      palatalSnoreCount: analysis.v2.palatalSnoreCount,
      mixedSnoreCount: analysis.v2.mixedSnoreCount,
      movementCount: analysis.v2.movementCount,
      ambientCount: analysis.v2.ambientCount,
      pauseCount: analysis.v2.pauseCount,
      pauseEvents: analysis.v2.pauseEvents,
      flaggedFrameRatioPct: analysis.v2.flaggedFrameRatio,
      quietRatioPct: analysis.v2.quietRatio,
      events: analysis.v2.events
    }
  };
  results.audioBenchmark.push(row);
  console.log(
    `[${sc.key}] GT(snore=${gen.groundTruth.snores}, mov=${gen.groundTruth.movements}, amb=${gen.groundTruth.ambient}, pause=${gen.groundTruth.pauses || 0}) | ` +
      `v1(flagged=${analysis.v1.flaggedFrameRatio}%) | ` +
      `v2.1(floor=${analysis.v2.noiseFloorDb}dBFS, snore=${analysis.v2.snoreCount}[pal=${analysis.v2.palatalSnoreCount},mix=${analysis.v2.mixedSnoreCount}], mov=${analysis.v2.movementCount}, amb=${analysis.v2.ambientCount}, pause=${analysis.v2.pauseCount})`
  );
}

runTest('Audio v2.1: quiet scenario produces 0 false alarms', () => {
  const q = results.audioBenchmark.find((r) => r.scenario === 'quiet');
  assert.strictEqual(q.v2.snoreCount, 0);
  assert.strictEqual(q.v2.movementCount, 0);
  assert.strictEqual(q.v2.pauseCount, 0);
  return `quietRatio=${q.v2.quietRatioPct}%`;
});

runTest('Audio v2.1: snoring scenario detects 6 palatal snores & 2 movements', () => {
  const s = results.audioBenchmark.find((r) => r.scenario === 'snoring');
  assert.strictEqual(s.v2.snoreCount, 6);
  assert.strictEqual(s.v2.palatalSnoreCount, 6);
  assert.strictEqual(s.v2.movementCount, 2);
  return `snore=${s.v2.snoreCount}/6 (palatal=${s.v2.palatalSnoreCount}), movement=${s.v2.movementCount}/2`;
});

function evalEventMetrics(detectedEvents, gtIntervals, totalFrames, frameDurSec) {
  let tp = 0;
  const matchedGt = new Set();
  for (const ev of detectedEvents) {
    let hit = false;
    for (let g = 0; g < gtIntervals.length; g++) {
      const gt = gtIntervals[g];
      const overlap = Math.min(ev.endSec, gt.endSec) - Math.max(ev.startSec, gt.startSec);
      // Require event overlap AND not a giant merged full-clip blob (>6s)
      if (overlap >= 0.4 && ev.durationSec <= 6.0) {
        hit = true;
        matchedGt.add(g);
        break;
      }
    }
    if (hit) tp++;
  }
  const fp = detectedEvents.length - tp;
  const fn = gtIntervals.length - matchedGt.size;
  const precision = detectedEvents.length > 0 ? Math.round((tp / detectedEvents.length) * 1000) / 10 : 0;
  const recall = gtIntervals.length > 0 ? Math.round((matchedGt.size / gtIntervals.length) * 1000) / 10 : 100;

  let bgFrames = 0;
  let bgFpFrames = 0;
  for (let i = 0; i < totalFrames; i++) {
    const t = i * frameDurSec + frameDurSec * 0.5;
    const inGt = gtIntervals.some((gt) => t >= gt.startSec && t <= gt.endSec);
    if (!inGt) {
      bgFrames++;
      const inDet = detectedEvents.some((ev) => t >= ev.startSec && t <= ev.endSec);
      if (inDet) bgFpFrames++;
    }
  }
  const bgFpRatePct = bgFrames > 0 ? Math.round((bgFpFrames / bgFrames) * 1000) / 10 : 0;
  return { tp, fp, fn, precision, recall, bgFpRatePct };
}

runTest('Audio v2.1 vs v1: fan_noise eliminates background false-positives (event P/R + bg FP rate)', () => {
  const f = results.audioBenchmark.find((r) => r.scenario === 'fan_noise');
  const gen = AudioAnalyzer.generateSyntheticScenario('fan_noise', 30);
  const an = AudioAnalyzer.analyzeSamples(gen.samples, gen.sampleRate);
  const v1M = evalEventMetrics(an.v1.events, gen.groundTruth.intervals, an.frames.length, 0.1);
  const v2M = evalEventMetrics(
    an.v2.events.filter((e) => e.type === 'snore'),
    gen.groundTruth.intervals,
    an.frames.length,
    0.1
  );
  f.v1.metrics = v1M;
  f.v2.metrics = v2M;
  assert.strictEqual(v1M.bgFpRatePct, 100);
  assert.strictEqual(v2M.bgFpRatePct, 0);
  assert.strictEqual(v2M.precision, 100);
  assert.strictEqual(v2M.recall, 100);
  return `v1(bgFP=${v1M.bgFpRatePct}%, P=${v1M.precision}%, R=${v1M.recall}%) vs v2.1(bgFP=${v2M.bgFpRatePct}%, P=${v2M.precision}%, R=${v2M.recall}%, flagged=${f.v2.flaggedFrameRatioPct}%)`;
});

runTest('Audio DSP multi-level background sweep (-35 / -28 / -23 / -18 dBFS): v1 vs v2.1 event P/R', () => {
  const sweepSpecs = [
    { label: '저소음 (-35 dBFS)', fanBgAmp: 0.068, fanSnoreAmp: 0.25 },
    { label: '중저소음 (-28 dBFS)', fanBgAmp: 0.15, fanSnoreAmp: 0.48 },
    { label: '중고소음 (-23 dBFS)', fanBgAmp: 0.27, fanSnoreAmp: 0.72 },
    { label: '고소음 (-18 dBFS)', fanBgAmp: 0.46, fanSnoreAmp: 0.96 }
  ];
  const lines = [];
  for (const sp of sweepSpecs) {
    const gen = AudioAnalyzer.generateSyntheticScenario('fan_noise', 30, {
      fanBgAmp: sp.fanBgAmp,
      fanSnoreAmp: sp.fanSnoreAmp
    });
    const an = AudioAnalyzer.analyzeSamples(gen.samples, gen.sampleRate);
    const v1M = evalEventMetrics(an.v1.events, gen.groundTruth.intervals, an.frames.length, 0.1);
    const v2M = evalEventMetrics(
      an.v2.events.filter((e) => e.type === 'snore'),
      gen.groundTruth.intervals,
      an.frames.length,
      0.1
    );
    results.noiseSweep.push({
      label: sp.label,
      noiseFloorDbfs: an.v2.noiseFloorDb,
      v1: Object.assign({ events: an.v1.snoreCount, flaggedPct: an.v1.flaggedFrameRatio }, v1M),
      v2: Object.assign({ snores: an.v2.snoreCount, flaggedPct: an.v2.flaggedFrameRatio }, v2M)
    });
    assert.strictEqual(v2M.bgFpRatePct, 0, `v2 bgFP failed at ${sp.label}`);
    assert.strictEqual(v2M.precision, 100, `v2 precision failed at ${sp.label}`);
    assert.strictEqual(v2M.recall, 100, `v2 recall failed at ${sp.label}`);
    lines.push(`${an.v2.noiseFloorDb}dBFS: v1(bgFP=${v1M.bgFpRatePct}%,R=${v1M.recall}%) vs v2(bgFP=${v2M.bgFpRatePct}%,P=100%,R=100%)`);
  }
  return lines.join(' | ');
});

runTest('Audio v2.1: restless scenario separates snores, movements, and ambient', () => {
  const r = results.audioBenchmark.find((x) => x.scenario === 'restless');
  assert.strictEqual(r.v2.snoreCount, 2);
  assert.strictEqual(r.v2.movementCount, 3);
  assert.strictEqual(r.v2.ambientCount, 1);
  return `snore=${r.v2.snoreCount}/2, mov=${r.v2.movementCount}/3, amb=${r.v2.ambientCount}/1`;
});

runTest('Audio v2.1: apnea_pause detects >=10s snoring interruption-resumption pattern & mixed band', () => {
  const ap = results.audioBenchmark.find((x) => x.scenario === 'apnea_pause');
  assert.strictEqual(ap.v2.snoreCount, 6);
  assert.strictEqual(ap.v2.pauseCount, 1);
  assert.ok(ap.v2.pauseEvents[0].durationSec >= 10.0);
  assert.ok(ap.v2.mixedSnoreCount >= 1);
  return `pause=${ap.v2.pauseCount} (${ap.v2.pauseEvents[0].durationSec}s, surge +${ap.v2.pauseEvents[0].surgeDb}dB), mixedSnores=${ap.v2.mixedSnoreCount}`;
});

// 4. Sleep Quality Scorer & NSF (Hirshkowitz 2015 / Ohayon 2017) Tests
runTest('SleepScorer & NSF (Hirshkowitz 2015 / Ohayon 2017) distinguishes optimal vs disrupted nights', () => {
  const goodNight = SleepScorer.evaluateSleepSession(SampleData.SAMPLE_LOGS[0]);
  const badNight = SleepScorer.evaluateSleepSession(SampleData.SAMPLE_LOGS[7]);
  assert.ok(goodNight.totalScore >= 90);
  assert.strictEqual(goodNight.nsfChecks.passedCount, 3);
  assert.ok(badNight.totalScore <= 55);
  assert.strictEqual(badNight.nsfChecks.latencyPass, false);
  assert.strictEqual(badNight.nsfChecks.wasoPass, false);
  return `good=${goodNight.totalScore}(NSF 3/3), bad=${badNight.totalScore}(NSF ${badNight.nsfChecks.passedCount}/3)`;
});

runTest('SleepScorer boundary clamping (extreme inputs never produce negative scores)', () => {
  const extreme = SleepScorer.evaluateSleepSession({
    bedTime: '02:00',
    wakeTime: '04:00',
    sleepLatencyMin: 90,
    awakeDuringNightMin: 60,
    caffeineIntakes: [{ time: '01:00', mg: 500 }],
    lifestyleFactors: ['lateMeal', 'alcohol', 'lateScreen', 'lateExercise', 'poorThermal', 'highStress', 'lateNap'],
    audioSummary: { measured: true, snoreCount: 20, movementCount: 20, ambientCount: 10, pauseCount: 3, quietRatio: 30 }
  });
  assert.ok(extreme.totalScore >= 0 && extreme.totalScore <= 100);
  assert.strictEqual(extreme.totalSleepMin, 0);
  return `clamped score=${extreme.totalScore}, totalSleepMin=${extreme.totalSleepMin}`;
});

// 5. Exact Phillips (2017) SRI (-100 + 200*P) & Wittmann (2006) SJL Tests
runTest('Phillips (2017) exact SRI (-100 + 200P): identical=100.0, 12h shift (P=0.333) yields negative/low score', () => {
  const identical = Insights.enrichLogs([
    { date: '2026-12-01', bedTime: '23:30', wakeTime: '07:00', sleepLatencyMin: 15, awakeDuringNightMin: 0 },
    { date: '2026-12-02', bedTime: '23:30', wakeTime: '07:00', sleepLatencyMin: 15, awakeDuringNightMin: 0 }
  ]);
  const sriSame = Insights.computeSleepRegularityIndex(identical);
  assert.strictEqual(sriSame.score, 100);

  // Day 1 asleep 00:00..08:00 (8h), Day 2 asleep 08:00..16:00 (8h, zero overlap -> 8h awake match only -> P = 8/24 = 0.3333 -> SRI = -33.3)
  const disjoint = [
    { date: '2026-12-01', bedMin: 1440, wakeMin: 1920, sleepLatencyMin: 0 },
    { date: '2026-12-02', bedMin: 1920, wakeMin: 2400, sleepLatencyMin: 0 }
  ];
  const sriDisjoint = Insights.computeSleepRegularityIndex(disjoint);
  assert.strictEqual(sriDisjoint.score, -33.3);
  return `identical=${sriSame.score}, non-overlapping 8h shift=${sriDisjoint.score} (P=${sriDisjoint.rawMatchPct}%)`;
});

runTest('Social Jetlag (Wittmann 2006): 2h weekend shift yields SJL = 120 min', () => {
  const logs = Insights.enrichLogs([
    { date: '2026-12-04', bedTime: '23:00', wakeTime: '07:00', sleepLatencyMin: 0, awakeDuringNightMin: 0 },
    { date: '2026-12-05', bedTime: '01:00', wakeTime: '09:00', sleepLatencyMin: 0, awakeDuringNightMin: 0 }
  ]);
  const sjl = Insights.computeSocialJetlag(logs);
  assert.strictEqual(sjl.sjlMin, 120);
  assert.strictEqual(sjl.mswStr, '03:00');
  assert.strictEqual(sjl.msfStr, '05:00');
  return `MSW=${sjl.mswStr}, MSF=${sjl.msfStr}, SJL=${sjl.sjlMin}m`;
});

runTest('Insights engine uses independent morningMood for Pearson r & avoids highSnoring/lateMeal collinearity', () => {
  const analysis = Insights.analyzeHistory(SampleData.SAMPLE_LOGS, { halfLifeHours: 5.0, typicalDoseMg: 150 });
  results.historySummary = {
    count: analysis.count,
    summary: analysis.summary,
    sri: analysis.sri,
    socialJetlag: analysis.socialJetlag,
    correlations: analysis.correlations,
    factorImpacts: analysis.factorImpacts,
    cutoffGuide: analysis.cutoffGuide,
    gardinerCutoff: analysis.gardinerCutoff,
    recommendations: analysis.recommendations,
    referenceCount: analysis.references.length
  };
  const cafCorr = analysis.correlations.find((c) => c.id === 'caffeine');
  const lateCafImpact = analysis.factorImpacts.find((f) => f.id === 'lateCaffeine');
  const snoreImpact = analysis.factorImpacts.find((f) => f.id === 'highSnoring');
  const mealImpact = analysis.factorImpacts.find((f) => f.id === 'lateMeal');
  assert.strictEqual(cafCorr.outcome, '기상 컨디션(1~5점)');
  assert.ok(cafCorr.r < -0.4);
  assert.ok(lateCafImpact && lateCafImpact.deltaMood < -0.5);
  assert.ok(snoreImpact && mealImpact && snoreImpact.daysWith !== mealImpact.daysWith, 'highSnoring and lateMeal must not share identical dates');
  assert.ok(analysis.sri.score >= 80 && analysis.sri.score <= 88, `Expected exact SRI ~85, got ${analysis.sri.score}`);
  assert.strictEqual(analysis.references.length, 8);
  return `avgScore=${analysis.summary.avgScore}, avgMood=${analysis.summary.avgMood}/5, SRI=${analysis.sri.score}, SJL=${analysis.socialJetlag.sjlMin}m, caf_r(mood)=${cafCorr.r}, cutoff=${analysis.cutoffGuide.cutoffTime}`;
});

runTest('Lifestyle factors accurately reflect literature (Okamoto-Mizuno heat/humid, Chang 4h context, Lovato nap)', () => {
  const thermal = Caffeine.LIFESTYLE_FACTORS.find((f) => f.id === 'poorThermal');
  const screen = Caffeine.LIFESTYLE_FACTORS.find((f) => f.id === 'lateScreen');
  const nap = Caffeine.LIFESTYLE_FACTORS.find((f) => f.id === 'lateNap');
  assert.strictEqual(Caffeine.LIFESTYLE_FACTORS.length, 7);
  assert.ok(thermal.label.includes('고온') && !thermal.description.includes('18~20'));
  assert.ok(screen.description.includes('4시간'));
  assert.ok(nap.citation.includes('Lovato'));
  return `factors=7 (6 literature + 1 heuristic stress), thermal=${thermal.label}`;
});

const outPath = path.join(__dirname, 'verification_results.json');
fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
console.log(`\nSaved verification results to ${outPath}`);
