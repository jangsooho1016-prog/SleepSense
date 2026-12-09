/**
 * SleepSense - Zero-dependency Local Static HTTP Server
 * Serves the app over http://127.0.0.1:4173 so browser microphone permissions (getUserMedia) work cleanly.
 * Path handling (stay inside this folder, refuse .git and other dot-files, 400 on malformed URLs)
 * lives in scripts/static_server.js and is covered by tests/verify.js.
 */
const { createStaticServer } = require('./scripts/static_server.js');

const PORT = Number(process.env.PORT) || 4173;

const server = createStaticServer(__dirname);

server.listen(PORT, '127.0.0.1', () => {
  console.log(`SleepSense running at http://127.0.0.1:${PORT}/`);
});
