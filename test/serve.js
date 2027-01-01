// A small local update server for the Windows test.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(process.argv[2]);
http.createServer((req, res) => {
  const file = path.join(root, path.basename(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  const size = fs.statSync(file).size, range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  if (range) {
    res.writeHead(206, { 'Content-Range': `bytes ${range[1]}-${range[2]}/${size}`, 'Content-Length': range[2] - range[1] + 1 });
    return fs.createReadStream(file, { start: +range[1], end: +range[2] }).pipe(res);
  }
  res.writeHead(200, { 'Content-Length': size });
  fs.createReadStream(file).pipe(res);
}).listen(8123, '127.0.0.1');
