// 自托管：把配置里所有 gh-proxy/raw 资源(jar、js规则、ext规则json)下载到 site/ 并改写为 qoder.zone 直链
// 目的：电视端不再依赖 gh-proxy，消除点击后拉取规则/jar 卡顿。在 build.mjs 之后运行
// 用法: node scripts/selfhost.mjs
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const BASE = 'https://tvbox-config-kyy5t3a4gd5.qoder.zone/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';

let text = fs.readFileSync(path.join(ROOT, 'dist/tvbox.json'), 'utf8');
// 网盘站 ext 形如 "真实URL$$$token存储键$$$参数"，URL 部分止于 $，只下载/改写真实部分
const urls = [...new Set(text.match(/https:\/\/gh-proxy\.com\/https:\/\/raw\.githubusercontent\.com\/[^"\\\s;$]+/g) || [])];
console.log('待自托管资源:', urls.length);

let ok = 0, fail = 0;
for (const u of urls) {
  const g = u.match(/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)/);
  if (!g) { fail++; continue; }
  const [, owner, repo, , fp] = g;
  const decoded = decodeURIComponent(fp).replace(/[\\/]/g, '_');
  const dest = path.join(ROOT, 'site', decoded);
  if (!fs.existsSync(dest) || fs.statSync(dest).size === 0) {
    try {
      const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(30000), headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 20 || /^<(!doctype|html)/i.test(buf.subarray(0, 40).toString('utf8').trim())) throw new Error('内容疑似错误页');
      fs.writeFileSync(dest, buf);
    } catch (e) { console.log(`✘ ${decoded}: ${e.message.slice(0, 40)}`); fail++; continue; }
  }
  text = text.split(u).join(BASE + encodeURIComponent(decoded).replace(/%2F/g, '/'));
  ok++;
}
fs.writeFileSync(path.join(ROOT, 'dist/tvbox.json'), text);
fs.writeFileSync(path.join(ROOT, 'site/tvbox.json'), text);
console.log(`✔ 自托管完成 ${ok} | 失败 ${fail} | 残留gh-proxy: ${(text.match(/gh-proxy\.com/g) || []).length}`);
