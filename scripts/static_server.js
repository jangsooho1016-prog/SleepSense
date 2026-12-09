/**
 * SleepSense - Shared zero-dependency static file server (used by server.js and the capture/PDF scripts).
 * - Resolves request paths strictly inside `root` (path.relative check, not a string prefix check)
 * - Refuses dot-files and dot-folders such as .git
 * - Malformed percent-encoding returns 400 instead of crashing the process
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const DEFAULT_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf'
};

/**
 * Returns an absolute path inside root, or a string error code: 'bad-request' | 'forbidden'.
 */
function resolveRequestPath(root, rawUrl, indexFile) {
  const cleanUrl = String(rawUrl || '/').split('?')[0].split('#')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(cleanUrl);
  } catch (_) {
    return 'bad-request';
  }
  if (decoded.includes('\0')) return 'bad-request';

  let relPath = decoded.replace(/^[/\\]+/, '');
  const index = indexFile === undefined ? 'index.html' : indexFile;
  if (relPath === '' && index) relPath = index;

  const rootAbs = path.resolve(root);
  const fullPath = path.resolve(rootAbs, relPath);
  const rel = path.relative(rootAbs, fullPath);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return 'forbidden';
  if (rel.split(path.sep).some((seg) => seg.startsWith('.'))) return 'forbidden';
  return fullPath;
}

function createStaticServer(root, options) {
  const opts = options || {};
  const mime = Object.assign({}, DEFAULT_MIME, opts.mime || {});
  const indexFile = opts.indexFile === undefined ? 'index.html' : opts.indexFile;

  return http.createServer((req, res) => {
    const resolved = resolveRequestPath(root, req.url, indexFile);
    if (resolved === 'bad-request') {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Bad Request');
    }
    if (resolved === 'forbidden') {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Forbidden');
    }
    fs.readFile(resolved, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not Found');
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
      res.end(data);
    });
  });
}

/**
 * Headless browser used by the capture/PDF scripts: BROWSER_PATH env var, else common Edge/Chrome locations.
 */
function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge'
  ].filter(Boolean);
  const found = candidates.find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch (_) {
      return false;
    }
  });
  if (!found) {
    throw new Error('Edge/Chrome not found. Set BROWSER_PATH to a Chromium-based browser executable.');
  }
  return found;
}

module.exports = { resolveRequestPath, createStaticServer, findBrowser, DEFAULT_MIME };
