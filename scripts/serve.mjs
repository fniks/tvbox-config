// 局域网静态服务：把 site/ 目录暴露给电视端导入
// 用法: node scripts/serve.mjs [端口]  (默认 8182)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const SITE = path.join(ROOT, 'site');
const PORT = Number(process.argv[2] || 8182);
const MIME = { '.json': 'application/json; charset=utf-8', '.html': 'text/html; charset=utf-8' };

http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  const file = path.normalize(path.join(SITE, rel));
  if (!file.startsWith(SITE + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Access-Control-Allow-Origin': '*' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '0.0.0.0', () => console.log(`serving ${SITE} on http://0.0.0.0:${PORT}`));
