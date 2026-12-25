const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '造父变星三维界面');
const args = process.argv.slice(2);
function option(name, fallback) {
  const exact = args.indexOf('--' + name);
  if (exact >= 0 && args[exact + 1]) return args[exact + 1];
  const inline = args.find(v => v.startsWith('--' + name + '='));
  return inline ? inline.slice(name.length + 3) : fallback;
}
const host = option('host', '127.0.0.1');
const port = Number(option('port', '7100'));
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'
};

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400); res.end('Bad request'); return; }
  if (pathname === '/') pathname = '/index.html';
  const target = path.resolve(root, '.' + pathname);
  if (!target.startsWith(root + path.sep)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(target, (statErr, stat) => {
    if (statErr || !stat.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(target).pipe(res);
  });
});
server.listen(port, host, () => console.log(`Cepheid preview: http://${host}:${port}/`));
function close() { server.close(() => process.exit(0)); }
process.on('SIGINT', close);
process.on('SIGTERM', close);
