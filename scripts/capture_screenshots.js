/**
 * Captures high-DPI screenshots of every SleepSense tab using local Microsoft Edge headless.
 * Uses async execFile so the in-process HTTP server can serve requests concurrently.
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SHOT_DIR = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  const relPath = cleanUrl === '/' ? 'index.html' : decodeURIComponent(cleanUrl).replace(/^\/+/, '');
  const fullPath = path.resolve(ROOT, relPath);
  if (!fullPath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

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
  { file: '02_caffeine.png', query: '?tab=caffeine', size: '1440,1360' },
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
