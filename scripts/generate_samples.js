/**
 * Generates reproducible 16-bit PCM WAV sample files in ./samples/
 * Includes the 5th Pevernagie (2010) 10s+ apnea pause-restart screening sample.
 */
const fs = require('fs');
const path = require('path');
const AudioAnalyzer = require('../src/audioAnalyzer.js');

const outDir = path.join(__dirname, '..', 'samples');
fs.mkdirSync(outDir, { recursive: true });

const scenarios = [
  { key: 'quiet', filename: 'sample_quiet_night.wav', dur: 30 },
  { key: 'snoring', filename: 'sample_snoring_night.wav', dur: 30 },
  { key: 'fan_noise', filename: 'sample_fan_noise_night.wav', dur: 30 },
  { key: 'restless', filename: 'sample_restless_night.wav', dur: 30 },
  { key: 'apnea_pause', filename: 'sample_apnea_pause_night.wav', dur: 40 }
];

const manifest = [];

for (const sc of scenarios) {
  const gen = AudioAnalyzer.generateSyntheticScenario(sc.key, sc.dur);
  const wavBuf = AudioAnalyzer.encodeWavPCM16(gen.samples, gen.sampleRate);
  const filePath = path.join(outDir, sc.filename);
  fs.writeFileSync(filePath, Buffer.from(wavBuf));
  manifest.push({
    scenario: sc.key,
    filename: sc.filename,
    bytes: wavBuf.byteLength,
    sampleRate: gen.sampleRate,
    durationSec: gen.durationSec,
    groundTruth: gen.groundTruth
  });
  console.log(`Generated ${sc.filename} (${(wavBuf.byteLength / 1024).toFixed(1)} KB, ${gen.durationSec}s)`);
}

fs.writeFileSync(
  path.join(outDir, 'manifest.json'),
  JSON.stringify(manifest, null, 2),
  'utf8'
);
console.log('Saved samples/manifest.json');
