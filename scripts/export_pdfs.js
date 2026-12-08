/**
 * Exports docs/final_report.html and docs/ai_collaboration_log.html to crisp A4 PDFs
 * using local Microsoft Edge headless (--print-to-pdf).
 * Re-run `node scripts/export_pdfs.js` after editing the HTML report sources.
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const DOCS_DIR = path.resolve(__dirname, '..', 'docs');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  const relPath = decodeURIComponent(cleanUrl).replace(/^\/+/, '');
  const fullPath = path.resolve(DOCS_DIR, relPath);
  if (!fullPath.startsWith(DOCS_DIR)) {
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

function runEdgePdf(args) {
  return new Promise((resolve, reject) => {
    execFile(EDGE_PATH, args, { timeout: 45000 }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = stderr;
        return reject(err);
      }
      resolve({ stdout, stderr });
    });
  });
}

const jobs = [
  {
    src: 'final_report.html',
    out: 'SleepSense_final_report.pdf'
  },
  {
    src: 'ai_collaboration_log.html',
    out: 'SleepSense_ai_collaboration_log.pdf'
  }
];

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sleepsense-pdf-'));
  console.log(`PDF export server on http://127.0.0.1:${port}`);
  try {
    for (const job of jobs) {
      const outPath = path.join(DOCS_DIR, job.out);
      const url = `http://127.0.0.1:${port}/${job.src}`;
      await runEdgePdf([
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--disable-extensions',
        '--virtual-time-budget=3500',
        `--user-data-dir=${profileDir}`,
        '--no-pdf-header-footer',
        '--print-to-pdf-no-header',
        `--print-to-pdf=${outPath}`,
        url
      ]);
      const stat = fs.statSync(outPath);
      console.log(`Exported ${job.out} (${(stat.size / 1024).toFixed(1)} KB)`);
    }
  } catch (err) {
    console.error('PDF export failed:', err.message);
    if (err.stderr) console.error(err.stderr.slice(0, 600));
    process.exitCode = 1;
  } finally {
    server.close();
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch (_) {}
  }
});
