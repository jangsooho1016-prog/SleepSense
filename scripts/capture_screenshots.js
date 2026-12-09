/**
 * Captures high-DPI screenshots of every SleepSense tab using a local headless Edge/Chrome.
 * Uses async execFile so the in-process HTTP server can serve requests concurrently.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { createStaticServer, findBrowser } = require('./static_server.js');

const ROOT = path.resolve(__dirname, '..');
const SHOT_DIR = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

// Edge/Chrome executable: BROWSER_PATH env var, else common install locations (see static_server.js)
const EDGE_PATH = findBrowser();

const server = createStaticServer(ROOT);

function runEdgeCapture(args) {
  return new Promise((resolve, reject) => {
    execFile(EDGE_PATH, args, { timeout: 30000 }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = stderr;
        return reject(err);
      }
      resolve({ stdout, stderr });
    });
  });
}

const targets = [
  { file: '01_dashboard.png', query: '?tab=dashboard&syncAudio=1', size: '1440,1220' },
  { file: '02_caffeine.png', query: '?tab=caffeine', size: '1440,1460' },
  { file: '03_audio_fan_v1v2.png', query: '?tab=audio&scenario=fan_noise', size: '1440,1280' },
  { file: '04_audio_snoring.png', query: '?tab=audio&scenario=snoring', size: '1440,1460' },
  { file: '05_insights.png', query: '?tab=insights', size: '1440,1580' },
  { file: '06_audio_apnea_pause.png', query: '?tab=audio&scenario=apnea_pause', size: '1440,1440' }
];

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sleepsense-edge-'));
  console.log(`Capture server listening on http://127.0.0.1:${port}`);
  try {
    for (const t of targets) {
      const outPath = path.join(SHOT_DIR, t.file);
      const url = `http://127.0.0.1:${port}/${t.query}`;
      await runEdgeCapture([
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--disable-extensions',
        '--hide-scrollbars',
        `--user-data-dir=${profileDir}`,
        '--force-device-scale-factor=1.5',
        `--window-size=${t.size}`,
        '--virtual-time-budget=2500',
        `--screenshot=${outPath}`,
        url
      ]);
      const stat = fs.statSync(outPath);
      console.log(`Captured ${t.file} (${(stat.size / 1024).toFixed(1)} KB)`);
    }
  } catch (err) {
    console.error('Capture failed:', err.message);
    if (err.stderr) console.error(err.stderr.slice(0, 600));
    process.exitCode = 1;
  } finally {
    server.close();
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch (_) {}
  }
});
