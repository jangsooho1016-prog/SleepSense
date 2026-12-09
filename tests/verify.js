/**
 * SleepSense - Automated Regression, Multi-Sample-Rate & 50-Seed Monte Carlo SNR Suite (26 Tests)
 * NOTE: Automated tests verify code-specification consistency, synthetic multi-rate DSP paths (8/16/44.1/48 kHz),
 * and multi-seed detection probability curves under the designed gating thresholds (SNR >= 6.5 dB, duration >= 0.4s).
 * They do NOT constitute real-world human or clinical validation.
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
  multiRateCheck: [],
  monteCarloSweep: [],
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

console.log('=== SleepSense Automated Regression, Multi-Rate & 50-Seed Monte Carlo Suite (26 Tests) ===\n');

// ==================== GROUP 1: CAFFEINE PK / PD & PRESETS (5) ====================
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
  assert.ok(res107at88 < 35.0 && res217at132 > 35.0);
  assert.ok(Math.abs(meanVal - 34.3) < 0.2);
  return `32.6mg & 36.0mg (mean ${meanVal.toFixed(1)}mg -> rounded 35.0mg); 107mg cutoff=${cutoff107.hoursBeforeBed}h (${cutoff107.cutoffTime})`;
});

runTest('4. PK/PD separation: CYP1A2 half-life guide excludes pregnancy; PD sensitivity adjusts bedtime threshold (35 vs 20mg)', () => {
  const gDef = Caffeine.suggestHalfLifeProfile('default');
  const gSmk = Caffeine.suggestHalfLifeProfile('smoker');
  const gOc = Caffeine.suggestHalfLifeProfile('oral_contraceptive');
  assert.strictEqual(gDef.halfLifeHours, 5.0);
  assert.strictEqual(gSmk.halfLifeHours, 3.5);
  assert.strictEqual(gOc.halfLifeHours, 7.0);
  // Ensure pregnancy is NOT mapped to 7.0h inside HALF_LIFE_GUIDES and safety exclusion note exists
  assert.strictEqual(Caffeine.HALF_LIFE_GUIDES.some((g) => g.label.includes('임신')), false);
  assert.ok(Caffeine.PREGNANCY_SAFETY_NOTE.includes('200 mg') && Caffeine.PREGNANCY_SAFETY_NOTE.includes('의료진'));
  // Ensure PD sensitivity lowers threshold rather than mutating half-life, and marks 20mg as initial heuristic
  assert.strictEqual(Caffeine.getBedtimeThresholdMg('standard'), 35.0);
  assert.strictEqual(Caffeine.getBedtimeThresholdMg('sensitive'), 20.0);
  assert.ok(Caffeine.THRESHOLD_SENSITIVITY_PROFILES.sensitive.label.includes('초기 휴리스틱'));
  const cStd = Caffeine.calculateRecommendedCutoff('23:45', 150, 5.0, 35.0);
  const cSens = Caffeine.calculateRecommendedCutoff('23:45', 150, 5.0, 20.0);
  assert.ok(cSens.hoursBeforeBed > cStd.hoursBeforeBed);
  return `PK(5.0/3.5/7.0h, pregnancy excluded), PD(35mg->${cStd.cutoffTime} vs 20mg->${cSens.cutoffTime} @23:45)`;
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

// ==================== GROUP 2: WAV / DSP, MULTI-RATE & 50-SEED MONTE CARLO SWEEP (9) ====================
runTest('6. WAV PCM16 encode/decode round-trip matches 8000 Hz sample rate & 30s length', () => {
  const gen = AudioAnalyzer.generateSyntheticScenario('snoring', 30);
  const wav = AudioAnalyzer.encodeWavPCM16(gen.samples, gen.sampleRate);
  const dec = AudioAnalyzer.decodeWavPCM16(wav);
  assert.strictEqual(dec.sampleRate, 8000);
  assert.strictEqual(dec.samples.length, gen.samples.length);
  return `decoded ${dec.samples.length} samples @ ${dec.sampleRate} Hz`;
});

runTest('7. Contiguous 80~4000 Hz FFT partition sums to 1.00 & streaming frame feature extractor matches batch', () => {
  const gen = AudioAnalyzer.generateSyntheticScenario('snoring', 30);
  const batch = AudioAnalyzer.extractFrameFeatures(gen.samples, gen.sampleRate);
  assert.strictEqual(batch.fftSize, 1024);
  assert.strictEqual(batch.hopSize, 800);
  assert.strictEqual(batch.windowDurMs, 128);
  assert.strictEqual(batch.binHz, 7.81);
  for (const f of batch.frames) {
    const sum = f.lowBandRatio + f.midBandRatio + f.highBandRatio;
    assert.ok(Math.abs(sum - 1.0) <= 0.005, `Band ratios must sum to 1.00, got ${sum}`);
  }
  // Streaming single-frame feature extractor matches batch feature output frame-for-frame
  // (NOTE: background noise floor estimation still differs: offline 25th pct vs live 3s median)
  const ctx = AudioAnalyzer.createFrameExtractorContext(gen.sampleRate, 0.1);
  for (const idx of [0, 25, 135]) {
    const streamed = AudioAnalyzer.extractSingleFrameFeature(gen.samples, idx * ctx.hopSize, ctx, idx * ctx.frameDurSec);
    assert.strictEqual(streamed.db, batch.frames[idx].db);
    assert.strictEqual(streamed.lowBandRatio, batch.frames[idx].lowBandRatio);
    assert.strictEqual(streamed.peakFreqHz, batch.frames[idx].peakFreqHz);
  }
  return `8000Hz: fft=1024, win=128ms, binHz=7.81Hz, bandSum=1.00, frameExtractor stream==batch`;
});

console.log('\n--- Audio DSP v1 vs v2.1 Synthetic Benchmark (8 kHz · 80~4000 Hz · dBFS / SNR) ---');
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
      windowDurMs: analysis.windowDurMs,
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

runTest('10. Audio v2.1 vs v1: fan_noise (-23.0 dBFS, single seed) background FP & 1-to-1 matching', () => {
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
  return `v1(bgFP=100%, R=0%) vs v2.1(bgFP=0%, P=100%, R=100%, detDur=${v2M.detDurSec}/${v2M.gtTotalDurSec}s [${v2M.durRetentionPct}%])`;
});

// 50-Seed Monte Carlo SNR Detection Probability Curve (50 seeds x 2 events = 100 events per SNR level!)
runTest('11. 50-seed Monte Carlo SNR curve (100 events/level): measures gating behavior (SNR>=6.5dB, dur>=0.4s)', () => {
  const SEEDS = 50;
  const sweepSpecs = [
    { label: '① 저소음 (-35 dBFS)', fanBgAmp: 0.068, fanSnoreAmp: 0.25 },
    { label: '② 중저소음 (-28 dBFS)', fanBgAmp: 0.15, fanSnoreAmp: 0.48 },
    { label: '③ 중고소음 (-23 dBFS)', fanBgAmp: 0.27, fanSnoreAmp: 0.72 },
    { label: '④ 고소음 (-18 dBFS)', fanBgAmp: 0.46, fanSnoreAmp: 0.96 },
    { label: '⑤ 저SNR 전이 1', fanBgAmp: 0.46, fanSnoreAmp: 0.70 },
    { label: '⑥ 저SNR 전이 2', fanBgAmp: 0.46, fanSnoreAmp: 0.65 },
    { label: '⑦ 저SNR 임계 하회', fanBgAmp: 0.46, fanSnoreAmp: 0.56 }
  ];

  console.log('\n--- 50-Seed Monte Carlo SNR Detection Probability Curve (100 events/level) ---');
  for (const sp of sweepSpecs) {
    let sumFloor = 0;
    let sumPeakSnr = 0;
    let v1Tp = 0;
    let v1BgFpSum = 0;
    let v2Tp = 0;
    let v2Fp = 0;
    let v2BgFpSum = 0;
    let v2DurRetSum = 0;
    const totalEvents = SEEDS * 2;

    for (let s = 0; s < SEEDS; s++) {
      const gen = AudioAnalyzer.generateSyntheticScenario('fan_noise', 30, {
        fanBgAmp: sp.fanBgAmp,
        fanSnoreAmp: sp.fanSnoreAmp,
        seed: 1001 + s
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
      sumFloor += an.v2.noiseFloorDb;
      sumPeakSnr += v2M.gtPeakSnrDb;
      v1Tp += v1M.tp;
      v1BgFpSum += v1M.bgFpRatePct;
      v2Tp += v2M.tp;
      v2Fp += v2M.fp;
      v2BgFpSum += v2M.bgFpRatePct;
      v2DurRetSum += v2M.durRetentionPct;
    }

    // Wilson score 95% CI for binomial recall proportion (n = totalEvents = 100)
    const pHat = v2Tp / totalEvents;
    const z = 1.959964;
    const denom = 1 + (z * z) / totalEvents;
    const center = (pHat + (z * z) / (2 * totalEvents)) / denom;
    const margin = (z * Math.sqrt((pHat * (1 - pHat) + (z * z) / (4 * totalEvents)) / totalEvents)) / denom;
    const ciLow = Math.max(0, Math.round((center - margin) * 1000) / 10);
    const ciHigh = Math.min(100, Math.round((center + margin) * 1000) / 10);

    const row = {
      label: sp.label,
      seeds: SEEDS,
      totalEvents,
      meanFloorDbfs: Math.round((sumFloor / SEEDS) * 10) / 10,
      meanPeakSnrDb: Math.round((sumPeakSnr / SEEDS) * 10) / 10,
      v1: {
        meanBgFpPct: Math.round((v1BgFpSum / SEEDS) * 10) / 10,
        recallPct: Math.round((v1Tp / totalEvents) * 1000) / 10
      },
      v2: {
        meanBgFpPct: Math.round((v2BgFpSum / SEEDS) * 10) / 10,
        precisionPct: v2Tp + v2Fp > 0 ? Math.round((v2Tp / (v2Tp + v2Fp)) * 1000) / 10 : 0,
        recallPct: Math.round((v2Tp / totalEvents) * 1000) / 10,
        recallCi95Pct: [ciLow, ciHigh],
        meanDurRetentionPct: Math.round((v2DurRetSum / SEEDS) * 10) / 10
      }
    };
    results.monteCarloSweep.push(row);
    console.log(
      `  ${row.label}[floor=${row.meanFloorDbfs}dBFS, meanPeakSNR=+${row.meanPeakSnrDb}dB]: ` +
        `v1(bgFP=${row.v1.meanBgFpPct}%, R=${row.v1.recallPct}%) | ` +
        `v2.1(bgFP=${row.v2.meanBgFpPct}%, P=${row.v2.precisionPct}%, R=${row.v2.recallPct}% [${ciLow}~${ciHigh}%], durRet=${row.v2.meanDurRetentionPct}%)`
    );
  }

  // Verify expected monotonic behavior: high SNR works (>=95% recall), low SNR (<+6.5 dB gate) drops to ~0%
  assert.ok(results.monteCarloSweep[0].v2.recallPct >= 98);
  assert.ok(results.monteCarloSweep[2].v2.recallPct >= 98);
  assert.ok(results.monteCarloSweep[3].v2.recallPct >= 95);
  assert.ok(results.monteCarloSweep[6].v2.recallPct <= 5);
  const t1 = results.monteCarloSweep[4];
  const t2 = results.monteCarloSweep[5];
  const low = results.monteCarloSweep[6];
  return `50 seeds (100 ev/lvl): +${t1.meanPeakSnrDb}dB->R ${t1.v2.recallPct}%, +${t2.meanPeakSnrDb}dB->R ${t2.v2.recallPct}%, +${low.meanPeakSnrDb}dB->R ${low.v2.recallPct}%`;
});

// NEW Test #12: Multi-Sample-Rate Verification (16 kHz, 44.1 kHz, 48 kHz synthetic paths)
runTest('12. Multi-sample-rate DSP verification (16 / 44.1 / 48 kHz synthetic snoring & fan_noise)', () => {
  const rates = [
    { sr: 16000, expFft: 2048, expWinMs: 128.0, expBinHz: 7.81 },
    { sr: 44100, expFft: 4096, expWinMs: 92.9, expBinHz: 10.77 },
    { sr: 48000, expFft: 4096, expWinMs: 85.3, expBinHz: 11.72 }
  ];
  const summary = [];
  for (const r of rates) {
    const genSnore = AudioAnalyzer.generateSyntheticScenario('snoring', 30, { sampleRate: r.sr });
    const anSnore = AudioAnalyzer.analyzeSamples(genSnore.samples, genSnore.sampleRate);
    assert.strictEqual(anSnore.fftSize, r.expFft);
    assert.strictEqual(anSnore.windowDurMs, r.expWinMs);
    assert.strictEqual(anSnore.binHz, r.expBinHz);
    assert.strictEqual(anSnore.v2.snoreCount, 6, `Expected 6 snores at ${r.sr}Hz, got ${anSnore.v2.snoreCount}`);
    // Verify zero gap in 80~4000 Hz partition at every rate
    for (const f of anSnore.frames) {
      const sum = f.lowBandRatio + f.midBandRatio + f.highBandRatio;
      assert.ok(Math.abs(sum - 1.0) <= 0.005, `Band sum failed at ${r.sr}Hz: ${sum}`);
    }

    const genFan = AudioAnalyzer.generateSyntheticScenario('fan_noise', 30, { sampleRate: r.sr });
    const anFan = AudioAnalyzer.analyzeSamples(genFan.samples, genFan.sampleRate);
    const v2FanM = evalEventMetrics(
      anFan.v2.events.filter((e) => e.type === 'snore'),
      genFan.groundTruth.intervals,
      anFan.frames,
      0.1,
      anFan.v2.noiseFloorDb
    );
    assert.strictEqual(v2FanM.bgFpRatePct, 0, `bgFP failed at ${r.sr}Hz`);
    assert.strictEqual(v2FanM.recall, 100, `fan recall failed at ${r.sr}Hz`);

    results.multiRateCheck.push({
      sampleRate: r.sr,
      fftSize: anSnore.fftSize,
      windowDurMs: anSnore.windowDurMs,
      binHz: anSnore.binHz,
      snoringDetected: anSnore.v2.snoreCount,
      movementsDetected: anSnore.v2.movementCount,
      fanBgFpPct: v2FanM.bgFpRatePct,
      fanRecallPct: v2FanM.recall
    });
    summary.push(`${r.sr}Hz(${anSnore.fftSize}pt,${anSnore.windowDurMs}ms,${anSnore.binHz}Hz/bin:snore=${anSnore.v2.snoreCount}/6,fanR=100%)`);
  }
  return summary.join(' | ');
});

runTest('13. Audio v2.1: restless synthetic clip separates 2 snores, 3 movements & 1 ambient', () => {
  const r = results.audioBenchmark.find((x) => x.scenario === 'restless');
  assert.strictEqual(r.v2.snoreCount, 2);
  assert.strictEqual(r.v2.movementCount, 3);
  assert.strictEqual(r.v2.ambientCount, 1);
  return `snore=${r.v2.snoreCount}/2, mov=${r.v2.movementCount}/3, amb=${r.v2.ambientCount}/1`;
});

runTest('14. Audio v2.1: apnea_pause (40s) detects >=10s snoring interruption-resumption pattern & mid-freq snore', () => {
  const ap = results.audioBenchmark.find((x) => x.scenario === 'apnea_pause');
  assert.strictEqual(ap.v2.snoreCount, 6);
  assert.strictEqual(ap.v2.pauseCount, 1);
  assert.ok(ap.v2.pauseEvents[0].durationSec >= 10.0);
  assert.ok(ap.v2.midFreqSnoreCount >= 1);
  return `pause=${ap.v2.pauseCount} (${ap.v2.pauseEvents[0].durationSec}s, surge +${ap.v2.pauseEvents[0].surgeDb}dB), midFreqSnores=${ap.v2.midFreqSnoreCount}`;
});

// ==================== GROUP 3: SLEEP TIMELINE, SCORER & NSF CRITERIA (3) ====================
runTest('15. Cross-midnight bedtime timeline (01:30→07:10) resolves 340m TIB & residual caffeine', () => {
  const tl = Caffeine.resolveSleepTimeline('01:30', '07:10');
  assert.strictEqual(tl.timeInBedMin, 340);
  const intakes = [
    { time: '14:00', mg: 155 },
    { time: '19:30', mg: 100 }
  ];
  const actual = Caffeine.computeResidualCaffeine(intakes, tl.bedMin, 5.0);
  assert.ok(actual > 70 && actual < 85);
  return `timeInBed=${tl.timeInBedMin}m, bedtimeResidual=${actual} mg`;
});

runTest('16. SleepScorer & NSF criteria separate nights & verify exact 20pt stimulus-control deduction formula', () => {
  const goodNight = SleepScorer.evaluateSleepSession(SampleData.SAMPLE_LOGS[0]);
  const badNight = SleepScorer.evaluateSleepSession(SampleData.SAMPLE_LOGS[7]);
  assert.ok(goodNight.totalScore >= 90);
  assert.strictEqual(goodNight.nsfChecks.passedCount, 3);
  assert.ok(badNight.totalScore <= 55);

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
  // Exact verification: residual=52.9mg -> cafPen=((52.9-35)/140)*11=1.41, factorPen=3.0 (1:1 uniform) -> 20-4.41=15.6
  assert.strictEqual(fig1Draft.breakdown.hygiene.score, 15.6);
  assert.ok(fig1Draft.primaryBottleneck.includes('카페인'));
  return `good=${goodNight.totalScore}, bad=${badNight.totalScore}, fig1Total=${fig1Draft.totalScore}, fig1Hygiene=${fig1Draft.breakdown.hygiene.score}/20 (caf -1.41, factor -3.0)`;
});

runTest('17. SleepScorer boundary clamping prevents negative scores (incl. 20pt axis 0-floor)', () => {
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
  assert.strictEqual(extreme.breakdown.hygiene.score, 0);
  assert.strictEqual(extreme.lifestylePenalty, 12);
  assert.strictEqual(extreme.totalSleepMin, 0);
  return `clamped total=${extreme.totalScore}, hygiene=${extreme.breakdown.hygiene.score}/20 (caf -11 + factor -12 -> 0 floor), totalSleepMin=${extreme.totalSleepMin}`;
});

// ==================== GROUP 4: CIRCADIAN, SPEARMAN/CI, SAMPLE GUARD & METADATA (4) ====================
runTest('18. Phillips (2017) exact SRI (-100 + 200P): identical=100.0, disjoint 8h shift=-33.3', () => {
  const identical = Insights.enrichLogs([
    { date: '2026-12-01', bedTime: '23:30', wakeTime: '07:00', sleepLatencyMin: 15, awakeDuringNightMin: 0 },
    { date: '2026-12-02', bedTime: '23:30', wakeTime: '07:00', sleepLatencyMin: 15, awakeDuringNightMin: 0 }
  ]);
  assert.strictEqual(Insights.computeSleepRegularityIndex(identical).score, 100);

  const disjoint = [
    { date: '2026-12-01', bedMin: 1440, wakeMin: 1920, sleepLatencyMin: 0 },
    { date: '2026-12-02', bedMin: 1920, wakeMin: 2400, sleepLatencyMin: 0 }
  ];
  const sriDisjoint = Insights.computeSleepRegularityIndex(disjoint);
  assert.strictEqual(sriDisjoint.score, -33.3);
  return `identical=100, disjoint 8h shift=${sriDisjoint.score} (P=${sriDisjoint.rawMatchPct}%)`;
});

runTest('19. Wittmann (2006) Social Jetlag: free nights = Fri/Sat evenings; 2h weekend shift yields SJL = 120 min', () => {
  // `date` = the evening the night starts. Sat 12-05 night is free (Sunday off); Sun 12-06 night precedes Monday work.
  assert.strictEqual(Insights.isFreeNight('2026-12-04'), true); // Fri
  assert.strictEqual(Insights.isFreeNight('2026-12-05'), true); // Sat
  assert.strictEqual(Insights.isFreeNight('2026-12-06'), false); // Sun
  assert.strictEqual(Insights.isFreeNight('2026-12-07'), false); // Mon
  const logs = Insights.enrichLogs([
    { date: '2026-12-05', bedTime: '01:00', wakeTime: '09:00', sleepLatencyMin: 0, awakeDuringNightMin: 0 },
    { date: '2026-12-06', bedTime: '23:00', wakeTime: '07:00', sleepLatencyMin: 0, awakeDuringNightMin: 0 }
  ]);
  const sjl = Insights.computeSocialJetlag(logs);
  assert.strictEqual(sjl.workDays, 1);
  assert.strictEqual(sjl.freeDays, 1);
  assert.strictEqual(sjl.sjlMin, 120);
  return `Fri/Sat free, Sun work -> MSW=${sjl.mswStr}, MSF=${sjl.msfStr}, SJL=${sjl.sjlMin}m`;
});

runTest('20. Insights engine: Spearman rho + 95% CI, n>=5 guard, antecedent/outcome & 16:00 vs 13:54 separation', () => {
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
  assert.strictEqual(cafCorr.role, 'antecedent');
  assert.strictEqual(analysis.factorImpacts.some((f) => f.id === 'highSnoring'), false);
  assert.strictEqual(analysis.nightOutcomeImpacts.length, 1);
  assert.strictEqual(analysis.factorImpacts.find((f) => f.id === 'lateCaffeine').meetsMinSample, true);
  assert.strictEqual(analysis.factorImpacts.find((f) => f.id === 'alcohol').meetsMinSample, false);
  // Confirm 16:00 empirical vs 13:54 model cutoff separation in recommendation copy
  const cafRec = analysis.recommendations[0];
  assert.ok(cafRec.evidence.includes('기준 16:00') && cafRec.evidence.includes('데이터 실측 컷오프 아님'));
  return `avgScore=${analysis.summary.avgScore}, SRI=${analysis.sri.score}, caf_rho=${cafCorr.rho} [${cafCorr.ciLow},${cafCorr.ciHigh}], 16:00 vs 13:54 separated`;
});

runTest('21. Lifestyle factor metadata checks (7 items, uniform -3 penalty, evidenceGrade & disclosure strings)', () => {
  const thermal = Caffeine.LIFESTYLE_FACTORS.find((f) => f.id === 'poorThermal');
  const screen = Caffeine.LIFESTYLE_FACTORS.find((f) => f.id === 'lateScreen');
  const nap = Caffeine.LIFESTYLE_FACTORS.find((f) => f.id === 'lateNap');
  assert.strictEqual(Caffeine.LIFESTYLE_FACTORS.length, 7);
  Caffeine.LIFESTYLE_FACTORS.forEach((f) => {
    assert.strictEqual(f.penalty, 3);
    assert.ok(f.evidenceGrade && f.evidenceGrade.length > 0);
  });
  assert.ok(thermal.label.includes('고온') && !thermal.description.includes('18~20'));
  assert.ok(screen.description.includes('4시간') && screen.description.includes('12명'));
  assert.ok(nap.citation.includes('Lovato'));
  return `factors=7, uniformPenalty=-3, evidenceGrades present`;
});

// ==================== GROUP 5: REGRESSIONS FOR 2026-12-09 REVIEW FIXES (5) ====================
runTest('22. Live-mic streaming extractor keeps the 100 ms hop grid at 16 / 44.1 / 48 kHz (4096-sample callbacks)', () => {
  const parts = [];
  for (const sr of [16000, 44100, 48000]) {
    const gen = AudioAnalyzer.generateSyntheticScenario('snoring', 30, { sampleRate: sr });
    const streamer = AudioAnalyzer.createStreamingFrameExtractor(sr, 0.1);
    for (let o = 0; o < gen.samples.length; o += 4096) {
      streamer.push(gen.samples.subarray(o, o + 4096));
    }
    const streamed = streamer.toExtracted();
    const batch = AudioAnalyzer.extractFrameFeatures(gen.samples, sr);
    // Same grid: frame k starts at k * hop, so the streamed clip can never be longer than the real audio
    assert.ok(streamed.durationSec <= 30.0 + 1e-9, `${sr}Hz streamed duration ${streamed.durationSec}s > 30s`);
    assert.ok(streamed.frames.length >= batch.frames.length - 1, `${sr}Hz lost frames`);
    for (const idx of [0, 50, 150, streamed.frames.length - 1]) {
      assert.strictEqual(streamed.frames[idx].db, batch.frames[idx].db, `${sr}Hz frame ${idx} dB mismatch`);
      assert.strictEqual(streamed.frames[idx].timeSec, batch.frames[idx].timeSec);
    }
    const sRes = AudioAnalyzer.analyzeExtractedFrames(streamed, {});
    const bRes = AudioAnalyzer.analyzeExtractedFrames(batch, {});
    const sStarts = sRes.v2.events.filter((e) => e.type === 'snore').map((e) => e.startSec);
    const bStarts = bRes.v2.events.filter((e) => e.type === 'snore').map((e) => e.startSec);
    assert.strictEqual(sStarts.length, 6, `${sr}Hz streamed snore count ${sStarts.length}`);
    assert.deepStrictEqual(sStarts, bStarts, `${sr}Hz snore start times drifted`);
    parts.push(`${sr}Hz ${streamed.durationSec}s/${streamed.frames.length}fr`);
  }
  return parts.join(' · ') + ' · snore starts == batch';
});

runTest('23. Local static server path guard: sibling-prefix folder, .git, traversal & malformed URL refused', () => {
  const { resolveRequestPath } = require('../scripts/static_server.js');
  const root = path.resolve(__dirname, '..');
  assert.strictEqual(resolveRequestPath(root, '/'), path.join(root, 'index.html'));
  assert.strictEqual(resolveRequestPath(root, '/src/app.js?x=1'), path.join(root, 'src', 'app.js'));
  const sibling = '/../' + path.basename(root) + '-secret/key.txt';
  assert.strictEqual(resolveRequestPath(root, sibling), 'forbidden');
  assert.strictEqual(resolveRequestPath(root, '/../../etc/passwd'), 'forbidden');
  assert.strictEqual(resolveRequestPath(root, '/%2e%2e/%2e%2e/etc/passwd'), 'forbidden');
  assert.strictEqual(resolveRequestPath(root, '/.git/config'), 'forbidden');
  assert.strictEqual(resolveRequestPath(root, '/%E0%A4%A'), 'bad-request');
  assert.strictEqual(resolveRequestPath(root, '/index.html%00.png'), 'bad-request');
  return 'sibling-prefix=403, .git=403, traversal=403, malformed %=400, NUL=400';
});

runTest('24. Empty history & unmeasured audio: no crash data path, and default 15/20 is never the bottleneck', () => {
  const empty = Insights.analyzeHistory([], { halfLifeHours: 5.0, typicalDoseMg: 150, targetThresholdMg: 20 });
  assert.strictEqual(empty.count, 0);
  assert.strictEqual(empty.summary, null);
  assert.deepStrictEqual(empty.enrichedLogs, []);
  assert.strictEqual(empty.cutoffGuide.targetThresholdMg, 20);

  const unmeasured = SleepScorer.evaluateSleepSession({
    bedTime: '23:45', wakeTime: '07:15', sleepLatencyMin: 18, awakeDuringNightMin: 10,
    caffeineIntakes: [{ time: '10:30', mg: 150 }, { time: '16:30', mg: 75 }], lifestyleFactors: ['lateScreen']
  });
  assert.strictEqual(unmeasured.audioMeasured, false);
  assert.strictEqual(unmeasured.breakdown.acoustic.score, 15);
  assert.ok(!unmeasured.primaryBottleneck.includes('코골이'), `bottleneck=${unmeasured.primaryBottleneck}`);
  return `empty: summary=null, enrichedLogs=[] · unmeasured bottleneck="${unmeasured.primaryBottleneck}"`;
});

runTest('25. Recommendation copy never claims n>=5 when unmet and never prints null/undefined/NaN', () => {
  const small = Insights.analyzeHistory(SampleData.SAMPLE_LOGS.slice(0, 8), { halfLifeHours: 5.0, typicalDoseMg: 150 });
  const late = small.factorImpacts.find((f) => f.id === 'lateCaffeine');
  assert.ok(late && !late.meetsMinSample, 'fixture must have an under-sampled late-caffeine group');
  assert.ok(!small.recommendations[0].evidence.includes('n≥5 충족'), small.recommendations[0].evidence);
  assert.ok(small.recommendations[0].evidence.includes('미충족'));

  const weekdayOnly = SampleData.SAMPLE_LOGS.filter((l) => Insights.isFreeNight(l.date) === false);
  const fixtures = [SampleData.SAMPLE_LOGS, SampleData.SAMPLE_LOGS.slice(0, 8), weekdayOnly, SampleData.SAMPLE_LOGS.slice(0, 1)];
  fixtures.forEach((logs) => {
    Insights.analyzeHistory(logs, { halfLifeHours: 5.0, typicalDoseMg: 150 }).recommendations.forEach((r) => {
      const text = [r.title, r.evidence, r.action].join(' ');
      assert.ok(!/null|undefined|NaN/.test(text), `bad text: ${text}`);
    });
  });
  return `n=${late.daysWith}/${late.daysWithout} -> '미충족' label · 4 fixtures free of null/undefined/NaN`;
});

runTest('26. Built-in sample log follows the evening-date convention (late free nights fall on Fri/Sat)', () => {
  const analysis = Insights.analyzeHistory(SampleData.SAMPLE_LOGS, { halfLifeHours: 5.0, typicalDoseMg: 150 });
  const lateWake = SampleData.SAMPLE_LOGS.filter((l) => Caffeine.parseTimeToMinutes(l.wakeTime) >= 9 * 60);
  assert.ok(lateWake.length >= 4);
  lateWake.forEach((l) => assert.strictEqual(Insights.isFreeNight(l.date), true, `${l.date} late wake is not a Fri/Sat night`));
  assert.strictEqual(analysis.socialJetlag.freeDays, 4);
  assert.strictEqual(analysis.socialJetlag.workDays, 10);
  return `late-wake nights=${lateWake.map((l) => l.date.slice(5)).join(',')} (all Fri/Sat) · SJL=${analysis.socialJetlag.sjlMin}m`;
});

const outPath = path.join(__dirname, 'verification_results.json');
// Only rewrite the tracked results file when something other than the timestamp changed,
// so a plain `node tests/verify.js` run does not leave a git diff behind.
let previous = null;
try {
  previous = JSON.parse(fs.readFileSync(outPath, 'utf8'));
} catch (_) {}
const strip = (r) => JSON.stringify(Object.assign({}, r, { executedAt: null }));
if (previous && strip(previous) === strip(JSON.parse(JSON.stringify(results)))) {
  console.log(`\nVerification results unchanged (${outPath} kept as is)`);
} else {
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
  console.log(`\nSaved verification results to ${outPath}`);
}
