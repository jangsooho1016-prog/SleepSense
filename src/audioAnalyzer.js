/**
 * SleepSense - Module 2: Sleep Audio DSP Analyzer (v1 Naive vs v2.1 Calibrated Spectral + Pause Pattern)
 *
 * Acoustic design notes:
 * - Analyzed band: 80 ~ 4000 Hz partitioned with ZERO gap into:
 *     Low  (80 ~ 500 Hz), Mid (500 ~ 1800 Hz), High (1800 ~ 4000 Hz), so low + mid + high = 1.00.
 * - Motivated by Pevernagie, Aarts & De Meyer (2010), Sleep Medicine Reviews ("The acoustics of snoring"),
 *   spectral subtypes are reported with neutral acoustic labels ("저주파 우세형" vs "중주파 동반형")
 *   rather than anatomical obstruction claims (which require sleep endoscopy / DISE).
 * - Thresholds (SNR >= 6.5 dB, avgLow >= 0.45 / >= 0.72, flatness < 0.42, avgHigh >= 0.45) are heuristic
 *   rules co-designed with synthetic scenarios.
 * - Supports both batch PCM analysis and streaming frame-by-frame feature extraction (discarding raw PCM).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SleepSense = root.SleepSense || {};
    root.SleepSense.AudioAnalyzer = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createRng(seed) {
    let s = seed >>> 0;
    return function () {
      s += 0x6d2b79f5;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function fftRadix2(real, imag) {
    const n = real.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) {
        j ^= bit;
      }
      j ^= bit;
      if (i < j) {
        let tmp = real[i];
        real[i] = real[j];
        real[j] = tmp;
        tmp = imag[i];
        imag[i] = imag[j];
        imag[j] = tmp;
      }
    }

    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wlenCos = Math.cos(ang);
      const wlenSin = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let wCos = 1;
        let wSin = 0;
        const half = len >> 1;
        for (let j = 0; j < half; j++) {
          const uRe = real[i + j];
          const uIm = imag[i + j];
          const vRe = real[i + j + half] * wCos - imag[i + j + half] * wSin;
          const vIm = real[i + j + half] * wSin + imag[i + j + half] * wCos;
          real[i + j] = uRe + vRe;
          imag[i + j] = uIm + vIm;
          real[i + j + half] = uRe - vRe;
          imag[i + j + half] = uIm - vIm;
          const nextCos = wCos * wlenCos - wSin * wlenSin;
          const nextSin = wCos * wlenSin + wSin * wlenCos;
          wCos = nextCos;
          wSin = nextSin;
        }
      }
    }
  }

  function percentile(sortedArr, p) {
    if (!sortedArr.length) return -60;
    const idx = Math.max(0, Math.min(sortedArr.length - 1, Math.floor(sortedArr.length * p)));
    return sortedArr[idx];
  }

  function createFrameExtractorContext(sampleRate, frameDurSec) {
    const sr = sampleRate || 8000;
    const durSec = frameDurSec || 0.1;
    const hopSize = Math.max(128, Math.round(sr * durSec));
    let fftSize = 512;
    while (fftSize < hopSize && fftSize < 4096) {
      fftSize <<= 1;
    }
    const hann = new Float64Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
    }
    return {
      sampleRate: sr,
      frameDurSec: durSec,
      hopSize,
      fftSize,
      windowDurMs: Math.round((fftSize / sr) * 10000) / 10,
      binHz: sr / fftSize,
      halfBins: fftSize >> 1,
      hann
    };
  }

  /**
   * Compute spectral + energy features for a single 100ms frame (used by both batch & streaming live mic).
   * Band partition is strictly contiguous over [80, 4000] Hz:
   *   Low  = [80, 500] Hz
   *   Mid  = (500, 1800] Hz
   *   High = (1800, 4000] Hz
   * -> lowBandRatio + midBandRatio + highBandRatio === 1.00 (no unassigned 60~80 Hz band).
   */
  function extractSingleFrameFeature(samples, offset, ctx, timeSec) {
    const { hopSize, fftSize, binHz, halfBins, hann } = ctx;

    let sumSq = 0;
    const availHop = Math.min(hopSize, samples.length - offset);
    for (let i = 0; i < availHop; i++) {
      const v = samples[offset + i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, availHop));
    const db = 20 * Math.log10(Math.max(rms, 1e-6));

    let zc = 0;
    for (let i = 1; i < availHop; i++) {
      if ((samples[offset + i] >= 0) !== (samples[offset + i - 1] >= 0)) zc++;
    }
    const zcr = zc / Math.max(1, availHop);

    const real = new Float64Array(fftSize);
    const imag = new Float64Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      const idx = offset + i;
      const sample = idx < samples.length ? samples[idx] : 0;
      real[i] = sample * hann[i];
    }
    fftRadix2(real, imag);

    let lowEnergy = 0;  // 80 ~ 500 Hz
    let midEnergy = 0;  // 500 ~ 1800 Hz
    let highEnergy = 0; // 1800 ~ 4000 Hz
    let totalEnergy = 0;
    let logSum = 0;
    let validBins = 0;
    let peakBin = 1;
    let peakMag = 0;

    for (let k = 1; k < halfBins; k++) {
      const freq = k * binHz;
      if (freq < 80 || freq > 4000) continue;
      const power = real[k] * real[k] + imag[k] * imag[k] + 1e-12;
      totalEnergy += power;
      logSum += Math.log(power);
      validBins++;

      if (power > peakMag) {
        peakMag = power;
        peakBin = k;
      }
      if (freq <= 500) lowEnergy += power;
      else if (freq <= 1800) midEnergy += power;
      else highEnergy += power;
    }

    const safeTotal = totalEnergy > 0 ? totalEnergy : 1e-12;
    const arithMean = safeTotal / Math.max(1, validBins);
    const geomMean = Math.exp(logSum / Math.max(1, validBins));
    const spectralFlatness = Math.min(1, geomMean / Math.max(arithMean, 1e-12));

    return {
      timeSec: Math.round(timeSec * 100) / 100,
      rms,
      db: Math.round(db * 10) / 10,
      zcr: Math.round(zcr * 1000) / 1000,
      lowBandRatio: Math.round((lowEnergy / safeTotal) * 1000) / 1000,
      midBandRatio: Math.round((midEnergy / safeTotal) * 1000) / 1000,
      highBandRatio: Math.round((highEnergy / safeTotal) * 1000) / 1000,
      spectralFlatness: Math.round(spectralFlatness * 1000) / 1000,
      peakFreqHz: Math.round(peakBin * binHz)
    };
  }

  function extractFrameFeatures(samples, sampleRate) {
    const ctx = createFrameExtractorContext(sampleRate, 0.1);
    const frames = [];

    for (let offset = 0; offset + ctx.hopSize <= samples.length; offset += ctx.hopSize) {
      frames.push(extractSingleFrameFeature(samples, offset, ctx, offset / ctx.sampleRate));
    }

    return {
      frames,
      sampleRate: ctx.sampleRate,
      fftSize: ctx.fftSize,
      hopSize: ctx.hopSize,
      windowDurMs: ctx.windowDurMs,
      binHz: Math.round(ctx.binHz * 100) / 100,
      durationSec: Math.round((samples.length / ctx.sampleRate) * 10) / 10,
      frameDurSec: ctx.frameDurSec
    };
  }

  /**
   * Streaming (live microphone) frame extractor.
   * Audio arrives in arbitrary chunks (e.g. 4096 samples from a ScriptProcessorNode). Each frame advances
   * exactly one hop (100 ms), and is only computed once BOTH a full hop and a full FFT window are buffered,
   * so frame k always starts at sample k * hopSize — the same grid as the batch extractor at every sample rate
   * (at 44.1/48 kHz the hop of 4410/4800 samples is longer than the 4096-pt FFT window).
   * Raw PCM is discarded as soon as it has been consumed.
   */
  function createStreamingFrameExtractor(sampleRate, frameDurSec) {
    const ctx = createFrameExtractorContext(sampleRate, frameDurSec || 0.1);
    const needed = Math.max(ctx.fftSize, ctx.hopSize);
    const frames = [];
    let pending = new Float32Array(0);

    function push(chunk) {
      const merged = new Float32Array(pending.length + chunk.length);
      merged.set(pending, 0);
      merged.set(chunk, pending.length);
      const produced = [];
      let offset = 0;
      while (merged.length - offset >= needed) {
        const feat = extractSingleFrameFeature(merged, offset, ctx, frames.length * ctx.frameDurSec);
        frames.push(feat);
        produced.push(feat);
        offset += ctx.hopSize;
      }
      pending = merged.slice(offset);
      return produced;
    }

    function toExtracted() {
      return {
        frames,
        sampleRate: ctx.sampleRate,
        fftSize: ctx.fftSize,
        hopSize: ctx.hopSize,
        windowDurMs: ctx.windowDurMs,
        binHz: Math.round(ctx.binHz * 100) / 100,
        durationSec: Math.round(frames.length * ctx.frameDurSec * 10) / 10,
        frameDurSec: ctx.frameDurSec
      };
    }

    return { ctx, frames, push, toExtracted };
  }

  function detectEventsV1(extracted, options) {
    const thresholdDb = (options && options.thresholdDb) || -26.0;
    const frames = extracted.frames;
    const frameDur = extracted.frameDurSec;
    const events = [];
    let activeStart = null;
    let peakDb = -100;
    let flaggedFrames = 0;

    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (f.db >= thresholdDb) {
        flaggedFrames++;
        if (activeStart === null) {
          activeStart = f.timeSec;
          peakDb = f.db;
        } else if (f.db > peakDb) {
          peakDb = f.db;
        }
      } else if (activeStart !== null) {
        const endSec = f.timeSec;
        const dur = Math.round((endSec - activeStart) * 100) / 100;
        if (dur >= 0.2) {
          events.push({
            type: 'snore',
            label: '코골이/소음(v1)',
            startSec: activeStart,
            endSec: endSec,
            durationSec: dur,
            peakDb: Math.round(peakDb * 10) / 10
          });
        }
        activeStart = null;
      }
    }
    if (activeStart !== null && frames.length > 0) {
      const endSec = Math.round((frames[frames.length - 1].timeSec + frameDur) * 100) / 100;
      events.push({
        type: 'snore',
        label: '코골이/소음(v1)',
        startSec: activeStart,
        endSec: endSec,
        durationSec: Math.round((endSec - activeStart) * 100) / 100,
        peakDb: Math.round(peakDb * 10) / 10
      });
    }

    const totalFlaggedSec = Math.round(flaggedFrames * frameDur * 10) / 10;
    const quietRatio = Math.max(
      0,
      Math.round((1 - flaggedFrames / Math.max(1, frames.length)) * 1000) / 10
    );

    return {
      version: 'v1',
      thresholdDb,
      noiseFloorDb: null,
      events,
      snoreCount: events.length,
      movementCount: 0,
      ambientCount: 0,
      snoreDurationSec: totalFlaggedSec,
      flaggedFrameRatio: Math.round((flaggedFrames / Math.max(1, frames.length)) * 1000) / 10,
      quietRatio,
      durationSec: extracted.durationSec
    };
  }

  /**
   * Algorithm v2.1 (Calibrated Noise-Floor + Contiguous 80~4000 Hz Spectral Classifier + >=10s Pause Pattern)
   */
  function detectEventsV2(extracted, options) {
    const opts = options || {};
    const snrThresholdDb = opts.snrThresholdDb || 6.5;
    const absFloorDb = opts.absFloorDb || -38.0;
    const frames = extracted.frames;
    const frameDur = extracted.frameDurSec;

    const sortedDb = frames.map((f) => f.db).sort((a, b) => a - b);
    const noiseFloorDb =
      typeof opts.calibratedNoiseFloorDb === 'number'
        ? Math.round(opts.calibratedNoiseFloorDb * 10) / 10
        : Math.round(percentile(sortedDb, 0.25) * 10) / 10;

    const activeFlags = new Array(frames.length).fill(false);
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const snrDb = f.db - noiseFloorDb;
      if (snrDb >= snrThresholdDb && f.db >= absFloorDb) {
        activeFlags[i] = true;
      }
    }

    for (let i = 1; i < activeFlags.length - 1; i++) {
      if (!activeFlags[i] && activeFlags[i - 1] && activeFlags[i + 1]) {
        activeFlags[i] = true;
      }
    }

    const events = [];
    let i = 0;
    while (i < frames.length) {
      if (!activeFlags[i]) {
        i++;
        continue;
      }
      const startIdx = i;
      while (i < frames.length && activeFlags[i]) {
        i++;
      }
      const endIdx = i - 1;
      const count = endIdx - startIdx + 1;
      const durationSec = Math.round(count * frameDur * 100) / 100;
      if (durationSec < 0.2) continue;

      let sumLow = 0;
      let sumMid = 0;
      let sumHigh = 0;
      let sumFlat = 0;
      let sumZcr = 0;
      let peakDb = -100;
      let peakSnr = 0;
      let dominantFreqSum = 0;

      for (let j = startIdx; j <= endIdx; j++) {
        const f = frames[j];
        sumLow += f.lowBandRatio;
        sumMid += f.midBandRatio;
        sumHigh += f.highBandRatio;
        sumFlat += f.spectralFlatness;
        sumZcr += f.zcr;
        dominantFreqSum += f.peakFreqHz;
        if (f.db > peakDb) peakDb = f.db;
        const snr = f.db - noiseFloorDb;
        if (snr > peakSnr) peakSnr = snr;
      }

      const avgLow = sumLow / count;
      const avgMid = sumMid / count;
      const avgHigh = sumHigh / count;
      const avgFlat = sumFlat / count;
      const avgZcr = sumZcr / count;
      const avgPeakFreq = Math.round(dominantFreqSum / count);

      let type = 'ambient';
      let label = '외부 소음';
      let snoreSubtype = null;

      // Exhaustive partition of snore candidates (avgLow + avgMid + avgHigh = 1.0 over 80~4000 Hz):
      // - avgLow >= 0.72           -> 저주파 우세형 (80~500 Hz >= 72%)
      // - 0.45 <= avgLow < 0.72    -> 중주파 동반형 (500~4000 Hz > 28%와 동치)
      // Acoustic labels only (no anatomical obstruction site claim without sleep endoscopy).
      if (
        durationSec >= 0.4 &&
        durationSec <= 4.5 &&
        avgLow >= 0.45 &&
        avgFlat < 0.42 &&
        avgPeakFreq <= 550
      ) {
        type = 'snore';
        snoreSubtype =
          avgLow >= 0.72
            ? '저주파 우세 (80~500Hz ≥72%)'
            : '중주파 동반 (avgLow<0.72, >500Hz >28% 동치)';
        label = avgLow >= 0.72 ? '코골이 (저주파 우세)' : '코골이 (중주파 동반)';
      } else if (
        durationSec >= 0.35 &&
        durationSec <= 3.5 &&
        avgHigh >= 0.45 &&
        (avgPeakFreq >= 1600 || avgZcr >= 0.22)
      ) {
        type = 'movement';
        label = '뒤척임/움직임';
      } else {
        type = 'ambient';
        label = '외부 소음';
      }

      events.push({
        type,
        label,
        snoreSubtype,
        startSec: frames[startIdx].timeSec,
        endSec: Math.round((frames[endIdx].timeSec + frameDur) * 100) / 100,
        durationSec,
        peakDb: Math.round(peakDb * 10) / 10,
        peakSnrDb: Math.round(peakSnr * 10) / 10,
        avgLowBandRatio: Math.round(avgLow * 100) / 100,
        avgMidBandRatio: Math.round(avgMid * 100) / 100,
        avgHighBandRatio: Math.round(avgHigh * 100) / 100,
        avgSpectralFlatness: Math.round(avgFlat * 100) / 100,
        avgPeakFreqHz: avgPeakFreq
      });
    }

    const snoreEvents = events.filter((e) => e.type === 'snore');
    const movementEvents = events.filter((e) => e.type === 'movement');
    const ambientEvents = events.filter((e) => e.type === 'ambient');

    // Acoustic snoring interruption-resumption reference pattern (non-diagnostic):
    // >= 10.0s quiet gap between two snoring bursts where resuming burst shows surge >= 2.5 dB or peakSnr >= 25 dB.
    const pauseEvents = [];
    for (let s = 1; s < snoreEvents.length; s++) {
      const prev = snoreEvents[s - 1];
      const curr = snoreEvents[s];
      const gapSec = Math.round((curr.startSec - prev.endSec) * 10) / 10;
      if (gapSec >= 10.0) {
        const hasMiddleEvent = events.some(
          (ev) => ev.startSec > prev.endSec + 0.2 && ev.endSec < curr.startSec - 0.2
        );
        const surgeDb = Math.round((curr.peakDb - prev.peakDb) * 10) / 10;
        if (!hasMiddleEvent && (surgeDb >= 2.5 || curr.peakSnrDb >= 25)) {
          pauseEvents.push({
            type: 'pause',
            label: '10초+ 코골이 중단 후 재개 (참고 패턴)',
            startSec: prev.endSec,
            endSec: curr.startSec,
            durationSec: gapSec,
            resumptionPeakDb: curr.peakDb,
            surgeDb
          });
        }
      }
    }

    const lowFreqSnoreCount = snoreEvents.filter((e) => e.avgLowBandRatio >= 0.72).length;
    const midFreqSnoreCount = snoreEvents.length - lowFreqSnoreCount;

    const snoreDurationSec =
      Math.round(snoreEvents.reduce((s, e) => s + e.durationSec, 0) * 10) / 10;
    const activeEventSec =
      Math.round(events.reduce((s, e) => s + e.durationSec, 0) * 10) / 10;
    const quietRatio = Math.max(
      0,
      Math.round((1 - activeEventSec / Math.max(0.1, extracted.durationSec)) * 1000) / 10
    );

    const durationMin = Math.max(extracted.durationSec / 60, 0.25);
    const disturbancePerMin = Math.round((events.length / durationMin) * 10) / 10;

    return {
      version: 'v2.1',
      noiseFloorDb,
      snrThresholdDb,
      events,
      pauseEvents,
      pauseCount: pauseEvents.length,
      snoreCount: snoreEvents.length,
      lowFreqSnoreCount,
      midFreqSnoreCount,
      movementCount: movementEvents.length,
      ambientCount: ambientEvents.length,
      snoreDurationSec,
      activeEventSec,
      flaggedFrameRatio:
        Math.round((activeEventSec / Math.max(0.1, extracted.durationSec)) * 1000) / 10,
      quietRatio,
      disturbancePerMin,
      durationSec: extracted.durationSec
    };
  }

  function analyzeExtractedFrames(extracted, options) {
    const v1 = detectEventsV1(extracted, options);
    const v2 = detectEventsV2(extracted, options);
    return {
      sampleRate: extracted.sampleRate,
      fftSize: extracted.fftSize,
      hopSize: extracted.hopSize,
      windowDurMs: extracted.windowDurMs,
      binHz: extracted.binHz,
      durationSec: extracted.durationSec,
      frames: extracted.frames,
      v1,
      v2
    };
  }

  function analyzeSamples(samples, sampleRate, options) {
    const extracted = extractFrameFeatures(samples, sampleRate);
    return analyzeExtractedFrames(extracted, options);
  }

  /**
   * Deterministic synthetic sleep audio scenarios (default 8,000 Hz; supports custom options.sampleRate & options.seed
   * for multi-rate 44.1/48 kHz validation and multi-seed Monte Carlo SNR sweeps).
   */
  function generateSyntheticScenario(scenarioName, durationSec, options) {
    const opts = options || {};
    const sr = typeof opts.sampleRate === 'number' && opts.sampleRate >= 8000 ? opts.sampleRate : 8000;
    const dur = durationSec || (scenarioName === 'apnea_pause' ? 40 : 30);
    const totalSamples = Math.round(sr * dur);
    const samples = new Float32Array(totalSamples);
    const seedMap = { quiet: 101, snoring: 202, fan_noise: 303, restless: 404, apnea_pause: 505 };
    const seed = typeof opts.seed === 'number' ? opts.seed : seedMap[scenarioName] || 404;
    const rng = createRng(seed);

    function addBroadbandNoise(amplitude) {
      let b0 = 0;
      for (let i = 0; i < totalSamples; i++) {
        const w = rng() * 2 - 1;
        b0 = 0.65 * b0 + 0.35 * w;
        samples[i] += b0 * amplitude;
      }
    }

    function addSnoreBurst(startSec, burstDurSec, amplitude, baseFreq, midOvertoneMix) {
      const start = Math.floor(startSec * sr);
      const len = Math.floor(burstDurSec * sr);
      const f0 = baseFreq || 145;
      const mix = midOvertoneMix || 0;
      for (let i = 0; i < len && start + i < totalSamples; i++) {
        const t = i / sr;
        const env = Math.sin((Math.PI * i) / len);
        const flutter = 0.78 + 0.22 * Math.sin(2 * Math.PI * 24 * t);
        let harmonic =
          0.55 * Math.sin(2 * Math.PI * f0 * t) +
          0.28 * Math.sin(2 * Math.PI * (f0 * 2) * t + 0.4) +
          0.14 * Math.sin(2 * Math.PI * (f0 * 3) * t + 1.1) +
          0.06 * (rng() * 2 - 1);
        if (mix > 0) {
          harmonic +=
            mix * (0.45 * Math.sin(2 * Math.PI * 760 * t) + 0.35 * Math.sin(2 * Math.PI * 1050 * t));
        }
        samples[start + i] += harmonic * env * flutter * amplitude;
      }
    }

    function addMovementBurst(startSec, burstDurSec, amplitude) {
      const start = Math.floor(startSec * sr);
      const len = Math.floor(burstDurSec * sr);
      let prev = 0;
      for (let i = 0; i < len && start + i < totalSamples; i++) {
        const env = Math.sin((Math.PI * i) / len);
        const raw = rng() * 2 - 1;
        const hp = raw - 0.85 * prev;
        prev = raw;
        samples[start + i] += hp * env * amplitude;
      }
    }

    function addExternalImpact(startSec, burstDurSec, amplitude) {
      const start = Math.floor(startSec * sr);
      const len = Math.floor(burstDurSec * sr);
      for (let i = 0; i < len && start + i < totalSamples; i++) {
        const t = i / sr;
        const decay = Math.exp((-6 * i) / len);
        const sig = 0.5 * Math.sin(2 * Math.PI * 720 * t) + 0.5 * (rng() * 2 - 1);
        samples[start + i] += sig * decay * amplitude;
      }
    }

    let groundTruth = { snores: 0, movements: 0, ambient: 0, pauses: 0, label: '', description: '' };

    if (scenarioName === 'quiet') {
      addBroadbandNoise(0.008);
      for (let t = 2; t < dur - 2; t += 4.5) {
        addSnoreBurst(t, 1.2, 0.004, 180, 0);
      }
      groundTruth = {
        snores: 0,
        movements: 0,
        ambient: 0,
        pauses: 0,
        label: '조용한 숙면 환경',
        description: '디지털 배경 음량 약 -53.6 dBFS의 조용한 침실 합성 테스트 샘플입니다.'
      };
    } else if (scenarioName === 'snoring') {
      addBroadbandNoise(0.01);
      const snoreTimes = [2.0, 6.4, 10.8, 15.6, 20.4, 25.0];
      snoreTimes.forEach((st, idx) => {
        addSnoreBurst(st, 1.3 + (idx % 2) * 0.3, 0.22 + (idx % 3) * 0.03, 138 + idx * 5, 0);
      });
      addMovementBurst(13.2, 0.75, 0.16);
      addMovementBurst(23.1, 0.65, 0.15);
      groundTruth = {
        snores: 6,
        movements: 2,
        ambient: 0,
        pauses: 0,
        label: '반복 코골이 + 뒤척임',
        description: '주기적 저주파 우세 코골이 6회와 고주파 이불 뒤척임 2회가 포함된 합성 샘플입니다.'
      };
    } else if (scenarioName === 'fan_noise') {
      const fanBgAmp = typeof opts.fanBgAmp === 'number' ? opts.fanBgAmp : 0.27;
      const fanSnoreAmp = typeof opts.fanSnoreAmp === 'number' ? opts.fanSnoreAmp : 0.72;
      addBroadbandNoise(fanBgAmp);
      for (let i = 0; i < totalSamples; i++) {
        samples[i] += 0.018 * (fanBgAmp / 0.27) * Math.sin((2 * Math.PI * 120 * i) / sr);
      }
      addSnoreBurst(7.5, 1.5, fanSnoreAmp, 150, 0);
      addSnoreBurst(19.5, 1.4, fanSnoreAmp * 1.03, 142, 0);
      groundTruth = {
        snores: 2,
        movements: 0,
        ambient: 0,
        pauses: 0,
        intervals: [
          { startSec: 7.5, endSec: 9.0, type: 'snore' },
          { startSec: 19.5, endSec: 20.9, type: 'snore' }
        ],
        label: '선풍기 배경소음 + 간헐 코골이 (v1/v2 비교)',
        description: '지속 배경소음(-23.0 dBFS) 속에서 실제 코골이 2회(정답 2.9s)만 발생하는 합성 검증 테스트입니다.'
      };
    } else if (scenarioName === 'apnea_pause') {
      addBroadbandNoise(0.01);
      addSnoreBurst(2.0, 1.3, 0.20, 145, 0);
      addSnoreBurst(6.2, 1.3, 0.21, 148, 0);
      addSnoreBurst(10.4, 1.3, 0.20, 142, 0);
      addSnoreBurst(24.6, 1.6, 0.44, 158, 0.85);
      addSnoreBurst(29.8, 1.3, 0.24, 150, 0.75);
      addSnoreBurst(34.2, 1.3, 0.22, 146, 0);
      groundTruth = {
        snores: 6,
        movements: 0,
        ambient: 0,
        pauses: 1,
        label: '10초+ 코골이 중단 후 재개 (참고 패턴)',
        description: '연속 코골이 후 13초 중단 뒤 강한 중주파 동반 재개 코골이가 나타나는 합성 샘플입니다(의학적 무호흡 진단 아님).'
      };
    } else {
      addBroadbandNoise(0.012);
      addSnoreBurst(4.0, 1.2, 0.20, 155, 0);
      addMovementBurst(8.5, 0.8, 0.18);
      addMovementBurst(14.0, 0.9, 0.17);
      addExternalImpact(18.5, 0.45, 0.28);
      addSnoreBurst(22.0, 1.3, 0.22, 148, 0);
      addMovementBurst(26.2, 0.7, 0.16);
      groundTruth = {
        snores: 2,
        movements: 3,
        ambient: 1,
        pauses: 0,
        label: '뒤척임 · 외부소음 혼합 (얕은 수면)',
        description: '뒤척임 3회, 코골이 2회, 외부 충격음 1회가 혼재된 합성 샘플입니다.'
      };
    }

    for (let i = 0; i < totalSamples; i++) {
      if (samples[i] > 0.99) samples[i] = 0.99;
      if (samples[i] < -0.99) samples[i] = -0.99;
    }

    return {
      samples,
      sampleRate: sr,
      durationSec: dur,
      scenarioName,
      groundTruth
    };
  }

  function encodeWavPCM16(samples, sampleRate) {
    const sr = sampleRate || 8000;
    const dataLength = samples.length * 2;
    const buffer = new ArrayBuffer(44 + dataLength);
    const view = new DataView(buffer);

    function writeString(offset, str) {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    }

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataLength, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, dataLength, true);

    let offset = 44;
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
    return buffer;
  }

  function decodeWavPCM16(bufferLike) {
    const view =
      bufferLike instanceof DataView
        ? bufferLike
        : bufferLike instanceof ArrayBuffer
        ? new DataView(bufferLike)
        : new DataView(bufferLike.buffer, bufferLike.byteOffset, bufferLike.byteLength);

    const numChannels = view.getUint16(22, true);
    const sampleRate = view.getUint32(24, true);
    const bitsPerSample = view.getUint16(34, true);
    if (bitsPerSample !== 16) {
      throw new Error('Only 16-bit PCM WAV supported in direct decoder (got ' + bitsPerSample + ')');
    }

    let pos = 12;
    let dataOffset = 44;
    let dataSize = view.byteLength - 44;
    while (pos + 8 <= view.byteLength) {
      const id =
        String.fromCharCode(view.getUint8(pos)) +
        String.fromCharCode(view.getUint8(pos + 1)) +
        String.fromCharCode(view.getUint8(pos + 2)) +
        String.fromCharCode(view.getUint8(pos + 3));
      const size = view.getUint32(pos + 4, true);
      if (id === 'data') {
        dataOffset = pos + 8;
        dataSize = Math.min(size, view.byteLength - dataOffset);
        break;
      }
      pos += 8 + size;
    }

    const totalFrames = Math.floor(dataSize / (2 * numChannels));
    const samples = new Float32Array(totalFrames);
    for (let i = 0; i < totalFrames; i++) {
      let sum = 0;
      for (let ch = 0; ch < numChannels; ch++) {
        const val = view.getInt16(dataOffset + (i * numChannels + ch) * 2, true);
        sum += val / 32768;
      }
      samples[i] = sum / numChannels;
    }

    return { samples, sampleRate, numChannels };
  }

  return {
    fftRadix2,
    createFrameExtractorContext,
    extractSingleFrameFeature,
    extractFrameFeatures,
    createStreamingFrameExtractor,
    detectEventsV1,
    detectEventsV2,
    analyzeExtractedFrames,
    analyzeSamples,
    generateSyntheticScenario,
    encodeWavPCM16,
    decodeWavPCM16
  };
});
