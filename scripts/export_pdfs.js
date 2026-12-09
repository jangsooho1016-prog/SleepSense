/**
 * Exports docs/final_report.html and docs/ai_collaboration_log.html to crisp A4 PDFs
 * using a local headless Edge/Chrome (--print-to-pdf).
 * Re-run `node scripts/export_pdfs.js` after editing the HTML report sources.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { createStaticServer, findBrowser } = require('./static_server.js');

const DOCS_DIR = path.resolve(__dirname, '..', 'docs');
// Edge/Chrome executable: BROWSER_PATH env var, else common install locations (see static_server.js)
const EDGE_PATH = findBrowser();

const server = createStaticServer(DOCS_DIR, { indexFile: null });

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
