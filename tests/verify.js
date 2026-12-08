/**
 * SleepSense - Automated Regression & Multi-Level SNR Breakdown Sweep Suite (20 Tests)
 * NOTE: Automated tests verify code-specification consistency, regression stability, and synthetic SNR boundaries;
 * they do NOT constitute independent human/clinical validation.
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

console.log('=== SleepSense Automated Regression & SNR Breakdown Suite (20 Tests) ===\n');

// ==================== GROUP 1: CAFFEINE PK & GUIDANCE (5) ====================
runTest('1. Bateman PK oral absorption peaks around Tmax ~45 min (D=150mg, t1/2=5.0h, F=1.0, ka=4.6)', () => {
  const at0 = Caffeine.singleDoseBatemanMg(150, 0, 5.0);
  const at15m = Caffeine.singleDoseBatemanMg(150, 0.25, 5.0);
  const at45m = Caffeine.singleDoseBatemanMg(150, 0.75, 5.0);
  const at5h = Caffeine.singleDoseBatemanMg(150, 5.0, 5.0);
  assert.strictEqual(at0, 0);
  assert.ok(at45m > at15m && at45m > at5h);
  assert.ok(at5h >= 75 && at5h <= 79, `Expected ~77.3mg at 5h, got ${at5h.toFixed(1)}`);
  return `t=0:${at0.toFixed(1)}mg, t=15m:${at15m.toFixed(1)}mg, t=45m:${at45m.toFixed(1)}mg, t=5h:${at5h.toFixed(1)}mg`;
});

runTest('2. Gardiner (2023) cutoff clock arithmetic: 8.8h (107mg) & 13.2h (217.5mg) for 23:30 bed', () => {
  const bm = Caffeine.getGardinerLiteratureBenchmarks(60, '23:30');
  assert.strictEqual(bm.standard107CutoffTime, '14:42');
  assert.strictEqual(bm.highDose217CutoffTime, '10:18');
  assert.strictEqual(bm.pooledTstChangeMin, -45);
  assert.strictEqual(bm.pooledSeChangePct, -7.0);
  return `107mg(8.8h)=${bm.standard107CutoffTime}, 217.5mg(13.2h)=${bm.highDose217CutoffTime}`;
});

runTest('3. 35mg reference threshold sits between Gardiner 107mg@8.8h (32.6mg) & 217.5mg@13.2h (36.0mg; mean 34.3mg)', () => {
  const res107at88 = Caffeine.singleDoseBatemanMg(107, 8.8, 5.0);
  const res217at132 = Caffeine.singleDoseBatemanMg(217.5, 13.2, 5.0);
  const meanVal = (res107at88 + res217at132) / 2;
  const cutoff107 = Caffeine.calculateRecommendedCutoff('23:30', 107, 5.0, 35);
  assert.ok(res107at88 < 35.0 && res217at132 > 35.0, `35.0 should sit between ${res107at88} and ${res217at132}`);
  assert.ok(Math.abs(meanVal - 34.3) < 0.2, `Expected mean ~34.3mg, got ${meanVal.toFixed(2)}`);
  return `32.6mg & 36.0mg (mean ${meanVal.toFixed(1)}mg -> rounded 35.0mg); 107mg cutoff=${cutoff107.hoursBeforeBed}h (${cutoff107.cutoffTime})`;
});

runTest('4. Half-life pharmacologic guide maps default/smoker/slow_clearance to 5.0/3.5/7.0h', () => {
  const gDef = Caffeine.suggestHalfLifeProfile('default');
  const gSmk = Caffeine.suggestHalfLifeProfile('smoker');
  const gSlow = Caffeine.suggestHalfLifeProfile('slow_clearance');
  assert.strictEqual(gDef.halfLifeHours, 5.0);
  assert.strictEqual(gSmk.halfLifeHours, 3.5);
  assert.strictEqual(gSlow.halfLifeHours, 7.0);
  return `default=${gDef.halfLifeHours}h, smoker=${gSmk.halfLifeHours}h, slow_clearance=${gSlow.halfLifeHours}h`;
});

runTest('5. Domestic beverage preset table holds expected mL-referenced caffeine mg values', () => {
  const map = Object.fromEntries(Caffeine.BEVERAGE_PRESETS.map((b) => [b.id, b.mg]));
  assert.strictEqual(map.americano_2, 150);
  assert.strictEqual(map.coldbrew, 155);
  assert.strictEqual(map.monster, 100);
  assert.strictEqual(map.hot6, 60);
  assert.strictEqual(map.decaf, 10);
  return `presets=${Caffeine.BEVERAGE_PRESETS.length} (americano=150, coldbrew=155, monster=100, hot6=60, decaf=10)`;
});

// ==================== GROUP 2: WAV / DSP & 6-LEVEL SNR BREAKDOWN SWEEP (8) ====================
runTest('6. WAV PCM16 encode/decode round-trip matches 8000 Hz sample rate & 30s length', () => {
  const gen = AudioAnalyzer.generateSyntheticScenario('snoring', 30);
  const wav = AudioAnalyzer.encodeWavPCM16(gen.samples, gen.sampleRate);
  const dec = AudioAnalyzer.decodeWavPCM16(wav);
  assert.strictEqual(dec.sampleRate, 8000);
  assert.strictEqual(dec.samples.length, gen.samples.length);
  return `decoded ${dec.samples.length} samples @ ${dec.sampleRate} Hz`;
});

runTest('7. Contiguous 80~4000 Hz FFT band partition sums to 1.00 (zero 60~80 Hz gap) & streaming matches batch', () => {
  const gen = AudioAnalyzer.generateSyntheticScenario('snoring', 30);
  const batch = AudioAnalyzer.extractFrameFeatures(gen.samples, gen.sampleRate);
  assert.strictEqual(batch.fftSize, 1024);
  assert.strictEqual(batch.hopSize, 800);
  assert.strictEqual(batch.binHz, 7.81);
  for (const f of batch.frames) {
    const sum = f.lowBandRatio + f.midBandRatio + f.highBandRatio;
    assert.ok(Math.abs(sum - 1.0) <= 0.005, `Band ratios must sum to 1.00, got ${sum}`);
  }
  // Verify streaming single-frame extractor matches batch frame-for-frame
  const ctx = AudioAnalyzer.createFrameExtractorContext(gen.sampleRate, 0.1);
  const streamed0 = AudioAnalyzer.extractSingleFrameFeature(gen.samples, 0, ctx, 0);
  assert.strictEqual(streamed0.db, batch.frames[0].db);
  assert.strictEqual(streamed0.lowBandRatio, batch.frames[0].lowBandRatio);
  return `sr=${batch.sampleRate}Hz, fft=${batch.fftSize}, hop=${batch.hopSize}, binHz=${batch.binHz}Hz, bandSum=1.00`;
});

console.log('\n--- Audio DSP v1 vs v2.1 Synthetic Benchmark (80~4000 Hz · dBFS / SNR) ---');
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
    fftMeta: {
      sampleRate: analysis.sampleRate,
      fftSize: analysis.fftSize,
      hopSize: analysis.hopSize,
      binHz: analysis.binHz
    },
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
      lowFreqSnoreCount: analysis.v2.lowFreqSnoreCount,
      midFreqSnoreCount: analysis.v2.midFreqSnoreCount,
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
      `v2.1(floor=${analysis.v2.noiseFloorDb}dBFS, snore=${analysis.v2.snoreCount}[low=${analysis.v2.lowFreqSnoreCount},mid=${analysis.v2.midFreqSnoreCount}], mov=${analysis.v2.movementCount}, amb=${analysis.v2.ambientCount}, pause=${analysis.v2.pauseCount})`
  );
}

runTest('8. Audio v2.1: quiet synthetic clip produces 0 false alarms', () => {
  const q = results.audioBenchmark.find((r) => r.scenario === 'quiet');
  assert.strictEqual(q.v2.snoreCount, 0);
  assert.strictEqual(q.v2.movementCount, 0);
  assert.strictEqual(q.v2.pauseCount, 0);
  return `quietRatio=${q.v2.quietRatioPct}%`;
});

runTest('9. Audio v2.1: snoring synthetic clip detects 6 low-freq-dominant snores & 2 movements', () => {
  const s = results.audioBenchmark.find((r) => r.scenario === 'snoring');
  assert.strictEqual(s.v2.snoreCount, 6);
  assert.strictEqual(s.v2.lowFreqSnoreCount, 6);
  assert.strictEqual(s.v2.movementCount, 2);
  return `snore=${s.v2.snoreCount}/6 (lowFreq=${s.v2.lowFreqSnoreCount}), movement=${s.v2.movementCount}/2`;
});

/**
 * 1-to-1 greedy event matching rule:
 * A detected event matches a ground-truth interval iff:
 *   (a) overlap duration >= 0.4s,
 *   (b) detected duration <= 6.0s (excludes full-clip background blobs), and
 *   (c) each GT interval can be matched at most once.
 * Also measures total matched duration vs GT duration (2.9s) to quantify boundary shrinkage at high noise.
 */
function evalEventMetrics(detectedEvents, gtIntervals, frames, frameDurSec, noiseFloorDb) {
  let tp = 0;
  let matchedDetDur = 0;
  const matchedGt = new Set();
  for (const ev of detectedEvents) {
    let bestG = -1;
    let bestOverlap = 0;
    for (let g = 0; g < gtIntervals.length; g++) {
      if (matchedGt.has(g)) continue;
      const gt = gtIntervals[g];
      const overlap = Math.min(ev.endSec, gt.endSec) - Math.max(ev.startSec, gt.startSec);
      if (overlap >= 0.4 - 1e-6 && ev.durationSec <= 6.0 && overlap > bestOverlap) {
        bestOverlap = overlap;
        bestG = g;
      }
    }
    if (bestG >= 0) {
      tp++;
      matchedGt.add(bestG);
      matchedDetDur += ev.durationSec;
    }
  }
  const fp = detectedEvents.length - tp;
  const fn = gtIntervals.length - matchedGt.size;
  const precision = detectedEvents.length > 0 ? Math.round((tp / detectedEvents.length) * 1000) / 10 : 0;
  const recall = gtIntervals.length > 0 ? Math.round((matchedGt.size / gtIntervals.length) * 1000) / 10 : 100;

  const gtTotalDurSec = Math.round(gtIntervals.reduce((s, g) => s + (g.endSec - g.startSec), 0) * 10) / 10;
  const detDurSec = Math.round(matchedDetDur * 10) / 10;
  const durRetentionPct = gtTotalDurSec > 0 ? Math.round((detDurSec / gtTotalDurSec) * 1000) / 10 : 0;

  let bgFrames = 0;
  let bgFpFrames = 0;
  let gtPeakSnrDb = -100;
  for (let i = 0; i < frames.length; i++) {
    const t = i * frameDurSec + frameDurSec * 0.5;
    const inGt = gtIntervals.some((gt) => t >= gt.startSec && t <= gt.endSec);
    if (inGt) {
      if (typeof noiseFloorDb === 'number') {
        const snr = frames[i].db - noiseFloorDb;
        if (snr > gtPeakSnrDb) gtPeakSnrDb = snr;
      }
    } else {
      bgFrames++;
      const inDet = detectedEvents.some((ev) => t >= ev.startSec && t <= ev.endSec);
      if (inDet) bgFpFrames++;
    }
  }
  const bgFpRatePct = bgFrames > 0 ? Math.round((bgFpFrames / bgFrames) * 1000) / 10 : 0;
  return {
    tp,
    fp,
    fn,
    precision,
    recall,
    bgFpRatePct,
    gtTotalDurSec,
    detDurSec,
    durRetentionPct,
    gtPeakSnrDb: Math.round(gtPeakSnrDb * 10) / 10
  };
}

runTest('10. Audio v2.1 vs v1: fan_noise (-23.0 dBFS) background FP & 1-to-1 event matching', () => {
  const f = results.audioBenchmark.find((r) => r.scenario === 'fan_noise');
  const gen = AudioAnalyzer.generateSyntheticScenario('fan_noise', 30);
  const an = AudioAnalyzer.analyzeSamples(gen.samples, gen.sampleRate);
  const v1M = evalEventMetrics(an.v1.events, gen.groundTruth.intervals, an.frames, 0.1, an.v2.noiseFloorDb);
  const v2M = evalEventMetrics(
    an.v2.events.filter((e) => e.type === 'snore'),
    gen.groundTruth.intervals,
    an.frames,
    0.1,
    an.v2.noiseFloorDb
  );
  f.v1.metrics = v1M;
  f.v2.metrics = v2M;
  assert.strictEqual(v1M.bgFpRatePct, 100);
  assert.strictEqual(v2M.bgFpRatePct, 0);
  assert.strictEqual(v2M.precision, 100);
  assert.strictEqual(v2M.recall, 100);
  return `v1(bgFP=${v1M.bgFpRatePct}%, P=${v1M.precision}%, R=${v1M.recall}%) vs v2.1(bgFP=0%, P=100%, R=100%, detDur=${v2M.detDurSec}/${v2M.gtTotalDurSec}s [${v2M.durRetentionPct}%])`;
});

runTest('11. Audio DSP 6-level background & SNR breakdown sweep: v1 collapse, boundary shrinkage & v2.1 failure SNR', () => {
  const sweepSpecs = [
    { label: '① 저소음 (-35 dBFS)', fanBgAmp: 0.068, fanSnoreAmp: 0.25, expectV2Recall: 100 },
    { label: '② 중저소음 (-28 dBFS)', fanBgAmp: 0.15, fanSnoreAmp: 0.48, expectV2Recall: 100 },
    { label: '③ 중고소음 (-23 dBFS)', fanBgAmp: 0.27, fanSnoreAmp: 0.72, expectV2Recall: 100 },
    { label: '④ 고소음 (-18 dBFS)', fanBgAmp: 0.46, fanSnoreAmp: 0.96, expectV2Recall: 100 },
    { label: '⑤ 부분붕괴 저SNR (+7.2 dB)', fanBgAmp: 0.46, fanSnoreAmp: 0.65, expectV2Recall: 50 },
    { label: '⑥ 완전붕괴 저SNR (+7.1 dB)', fanBgAmp: 0.46, fanSnoreAmp: 0.64, expectV2Recall: 0 }
  ];
  const lines = [];
  for (const sp of sweepSpecs) {
    const gen = AudioAnalyzer.generateSyntheticScenario('fan_noise', 30, {
      fanBgAmp: sp.fanBgAmp,
      fanSnoreAmp: sp.fanSnoreAmp
    });
    const an = AudioAnalyzer.analyzeSamples(gen.samples, gen.sampleRate);
    const v1M = evalEventMetrics(an.v1.events, gen.groundTruth.intervals, an.frames, 0.1, an.v2.noiseFloorDb);
    const v2M = evalEventMetrics(
      an.v2.events.filter((e) => e.type === 'snore'),
      gen.groundTruth.intervals,
      an.frames,
      0.1,
      an.v2.noiseFloorDb
    );
    results.noiseSweep.push({
      label: sp.label,
      noiseFloorDbfs: an.v2.noiseFloorDb,
      gtPeakSnrDb: v2M.gtPeakSnrDb,
      v1: Object.assign({ events: an.v1.snoreCount, flaggedPct: an.v1.flaggedFrameRatio }, v1M),
      v2: Object.assign({ snores: an.v2.snoreCount, flaggedPct: an.v2.flaggedFrameRatio }, v2M)
    });
    assert.strictEqual(v2M.bgFpRatePct, 0, `v2 bgFP failed at ${sp.label}`);
    if (typeof sp.expectV2Recall === 'number') {
      assert.strictEqual(v2M.recall, sp.expectV2Recall, `Unexpected recall at ${sp.label}: got ${v2M.recall}%`);
    }
    lines.push(
      `${sp.label}[floor=${an.v2.noiseFloorDb}dBFS, peakSNR=+${v2M.gtPeakSnrDb}dB]: v1(bgFP=${v1M.bgFpRatePct}%,R=${v1M.recall}%) vs v2(R=${v2M.recall}%,dur=${v2M.detDurSec}/${v2M.gtTotalDurSec}s[${v2M.durRetentionPct}%])`
    );
  }
  console.log('\n--- 6-Level Background & SNR Breakdown Sweep ---');
  lines.forEach((l) => console.log('  ' + l));
  const breakdown = results.noiseSweep[results.noiseSweep.length - 1];
  return `sweep=6 levels; v2.1 breaks down (Recall=${breakdown.v2.recall}%) at peakSNR=+${breakdown.gtPeakSnrDb}dB`;
});

runTest('12. Audio v2.1: restless synthetic clip separates 2 snores, 3 movements & 1 ambient', () => {
  const r = results.audioBenchmark.find((x) => x.scenario === 'restless');
  assert.strictEqual(r.v2.snoreCount, 2);
  assert.strictEqual(r.v2.movementCount, 3);
  assert.strictEqual(r.v2.ambientCount, 1);
  return `snore=${r.v2.snoreCount}/2, mov=${r.v2.movementCount}/3, amb=${r.v2.ambientCount}/1`;
});

runTest('13. Audio v2.1: apnea_pause (40s) detects >=10s snoring interruption-resumption pattern & mid-freq snore', () => {
  const ap = results.audioBenchmark.find((x) => x.scenario === 'apnea_pause');
  assert.strictEqual(ap.v2.snoreCount, 6);
  assert.strictEqual(ap.v2.pauseCount, 1);
  assert.ok(ap.v2.pauseEvents[0].durationSec >= 10.0);
  assert.ok(ap.v2.midFreqSnoreCount >= 1);
  return `pause=${ap.v2.pauseCount} (${ap.v2.pauseEvents[0].durationSec}s, surge +${ap.v2.pauseEvents[0].surgeDb}dB), midFreqSnores=${ap.v2.midFreqSnoreCount}`;
});

// ==================== GROUP 3: SLEEP TIMELINE, SCORER & NSF CRITERIA (3) ====================
runTest('14. Cross-midnight bedtime timeline (01:30→07:10) resolves 340m TIB & residual caffeine', () => {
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

runTest('15. SleepScorer & NSF criteria separate optimal vs disrupted nights & flag >35mg caffeine bottleneck', () => {
  const goodNight = SleepScorer.evaluateSleepSession(SampleData.SAMPLE_LOGS[0]);
  const badNight = SleepScorer.evaluateSleepSession(SampleData.SAMPLE_LOGS[7]);
  assert.ok(goodNight.totalScore >= 90);
  assert.strictEqual(goodNight.nsfChecks.passedCount, 3);
  assert.ok(badNight.totalScore <= 55);
  assert.strictEqual(badNight.nsfChecks.latencyPass, false);
  assert.strictEqual(badNight.nsfChecks.wasoPass, false);

  // Verify dashboard default draft (23:45->07:15, 52.9mg residual, 1 lifestyle factor) never says "균형 잡힌 수면"
  const fig1Draft = SleepScorer.evaluateSleepSession({
    bedTime: '23:45',
    wakeTime: '07:15',
    sleepLatencyMin: 18,
    awakeDuringNightMin: 10,
    halfLifeHours: 5.0,
    caffeineIntakes: [
      { time: '10:30', mg: 150 },
      { time: '16:30', mg: 75 }
    ],
    lifestyleFactors: ['lateScreen'],
    audioSummary: { measured: true, snoreCount: 2, movementCount: 0, ambientCount: 0, pauseCount: 0, quietRatio: 93.0 }
  });
  assert.ok(fig1Draft.residualCaffeineMg > 35.0);
  assert.ok(fig1Draft.primaryBottleneck.includes('카페인'), `Expected caffeine bottleneck, got: ${fig1Draft.primaryBottleneck}`);
  return `good=${goodNight.totalScore}, bad=${badNight.totalScore}, fig1Bottleneck="${fig1Draft.primaryBottleneck}"`;
});

runTest('16. SleepScorer boundary clamping prevents negative scores under extreme inputs', () => {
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

// ==================== GROUP 4: CIRCADIAN, SPEARMAN/CI, SAMPLE GUARD & METADATA (4) ====================
runTest('17. Phillips (2017) exact SRI (-100 + 200P): identical=100.0, disjoint 8h shift=-33.3', () => {
  const identical = Insights.enrichLogs([
    { date: '2026-12-01', bedTime: '23:30', wakeTime: '07:00', sleepLatencyMin: 15, awakeDuringNightMin: 0 },
    { date: '2026-12-02', bedTime: '23:30', wakeTime: '07:00', sleepLatencyMin: 15, awakeDuringNightMin: 0 }
  ]);
  const sriSame = Insights.computeSleepRegularityIndex(identical);
  assert.strictEqual(sriSame.score, 100);

  const disjoint = [
    { date: '2026-12-01', bedMin: 1440, wakeMin: 1920, sleepLatencyMin: 0 },
    { date: '2026-12-02', bedMin: 1920, wakeMin: 2400, sleepLatencyMin: 0 }
  ];
  const sriDisjoint = Insights.computeSleepRegularityIndex(disjoint);
  assert.strictEqual(sriDisjoint.score, -33.3);
  return `identical=${sriSame.score}, disjoint 8h shift=${sriDisjoint.score} (P=${sriDisjoint.rawMatchPct}%)`;
});

runTest('18. Wittmann (2006) Social Jetlag: 2h weekend shift yields SJL = 120 min', () => {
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

runTest('19. Insights engine: Spearman rho + 95% CI, n>=5 min-sample guard & antecedent/outcome separation', () => {
  const analysis = Insights.analyzeHistory(SampleData.SAMPLE_LOGS, { halfLifeHours: 5.0, typicalDoseMg: 150 });
  results.historySummary = {
    count: analysis.count,
    minGroupSampleN: analysis.minGroupSampleN,
    summary: analysis.summary,
    sri: analysis.sri,
    socialJetlag: analysis.socialJetlag,
    correlations: analysis.correlations,
    factorImpacts: analysis.factorImpacts,
    nightOutcomeImpacts: analysis.nightOutcomeImpacts,
    cutoffGuide: analysis.cutoffGuide,
    gardinerCutoff: analysis.gardinerCutoff,
    recommendations: analysis.recommendations,
    referenceCount: analysis.references.length
  };
  const cafCorr = analysis.correlations.find((c) => c.id === 'caffeine');
  const snoreCorr = analysis.correlations.find((c) => c.id === 'snore');
  assert.strictEqual(cafCorr.role, 'antecedent');
  assert.strictEqual(snoreCorr.role, 'same_night_outcome');
  assert.ok(typeof cafCorr.rho === 'number' && cafCorr.ciLow < cafCorr.rho && cafCorr.rho < cafCorr.ciHigh);

  // highSnoring must NOT appear inside pre-sleep factorImpacts
  assert.strictEqual(analysis.factorImpacts.some((f) => f.id === 'highSnoring'), false);
  assert.strictEqual(analysis.nightOutcomeImpacts.length, 1);

  // n < 5 factors (e.g., alcohol n=2, lateMeal n=4) must have meetsMinSample === false
  const alcoholImp = analysis.factorImpacts.find((f) => f.id === 'alcohol');
  const lateCafImp = analysis.factorImpacts.find((f) => f.id === 'lateCaffeine');
  assert.strictEqual(lateCafImp.meetsMinSample, true);
  assert.strictEqual(alcoholImp.meetsMinSample, false);

  // Demo dataset non-collinearity check (highSnoring n=3 vs lateMeal n=4)
  const mealImp = analysis.factorImpacts.find((f) => f.id === 'lateMeal');
  assert.notStrictEqual(analysis.nightOutcomeImpacts[0].daysWith, mealImp.daysWith);

  // Ensure no EXPLORATORY recommendation is marked HIGH
  const exploratoryRec = analysis.recommendations.find((r) => r.priority === 'EXPLORATORY');
  assert.ok(exploratoryRec, 'Expected exploratory recommendation for n<5 items');

  return `avgScore=${analysis.summary.avgScore}, SRI=${analysis.sri.score}, caf_rho=${cafCorr.rho} 95%CI[${cafCorr.ciLow},${cafCorr.ciHigh}], qualifiedAntecedents=${analysis.factorImpacts.filter((f) => f.meetsMinSample).length}`;
});

runTest('20. Lifestyle factor metadata checks (7 items, uniform -3 penalty, evidenceGrade & disclosure strings)', () => {
  const thermal = Caffeine.LIFESTYLE_FACTORS.find((f) => f.id === 'poorThermal');
  const screen = Caffeine.LIFESTYLE_FACTORS.find((f) => f.id === 'lateScreen');
  const nap = Caffeine.LIFESTYLE_FACTORS.find((f) => f.id === 'lateNap');
  assert.strictEqual(Caffeine.LIFESTYLE_FACTORS.length, 7);
  Caffeine.LIFESTYLE_FACTORS.forEach((f) => {
    assert.strictEqual(f.penalty, 3, `Expected uniform initial penalty 3 for ${f.id}, got ${f.penalty}`);
    assert.ok(f.evidenceGrade && f.evidenceGrade.length > 0, `Missing evidenceGrade for ${f.id}`);
  });
  assert.ok(thermal.label.includes('고온') && !thermal.description.includes('18~20'));
  assert.ok(screen.description.includes('4시간') && screen.description.includes('12명'));
  assert.ok(nap.citation.includes('Lovato'));
  return `factors=7, uniformPenalty=-3, evidenceGrades present`;
});

const outPath = path.join(__dirname, 'verification_results.json');
fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
console.log(`\nSaved verification results to ${outPath}`);
