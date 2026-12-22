// 自托管 v2：按上游原始目录结构(owner/repo/ref/path)镜像到 site/，保持 js 相对 import 可解析
// 背景：v1 把路径打平改名后，123 个 js 规则里的 `../lib/xxx.js` 相对导入全部 404，
//       FongMi 初始化 js 爬虫即报"爬虫加载失败"。保留目录后相对 import 与 ext 里的 `./lib/x.js` 均自然命中。
// 用法: node scripts/selfhost.mjs   （在 build.mjs 之后运行，改写 dist/tvbox.json 并同步 site/tvbox.json）
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const BASE = 'https://tvbox-config-kyy5t3a4gd5.qoder.zone/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const RAW = 'https://raw.githubusercontent.com/';
const PROXY = 'https://gh-proxy.com/';

let text = fs.readFileSync(path.join(ROOT, 'dist/tvbox.json'), 'utf8');
// 网盘站 ext 形如 "真实URL$$$token存储键$$$参数"，URL 部分止于 $，只下载/改写真实部分
const urls = [...new Set(text.match(/https:\/\/gh-proxy\.com\/https:\/\/raw\.githubusercontent\.com\/[^"\\\s;$]+/g) || [])];
console.log('配置内待自托管资源:', urls.length);

// raw url → site/ 相对路径（posix 风格，用做 storage key 与文件路径）
function keyOf(rawUrl) {
  const u = new URL(rawUrl);
  if (u.hostname !== 'raw.githubusercontent.com') return null;
  const segs = decodeURIComponent(u.pathname).slice(1).split('/').filter(s => s && s !== '.' && s !== '..');
  return segs.map(s => s.replace(/[<>:"\\|?#%\s]/g, '_')).join('/');
}
const encPath = k => k.split('/').map(encodeURIComponent).join('/');

const done = new Set(); // key
const urlToKey = new Map();
let ok = 0, fail = 0, extra = 0;

async function ensure(inputUrl) {
  const rawUrl = inputUrl.startsWith(PROXY) ? inputUrl.slice(PROXY.length) : inputUrl;
  if (urlToKey.has(rawUrl)) return urlToKey.get(rawUrl);
  const key = keyOf(rawUrl);
  if (!key) return null;
  urlToKey.set(rawUrl, key);
  const fp = path.join(ROOT, 'site', key);
  let content = null;
  if (fs.existsSync(fp) && fs.statSync(fp).size > 0) {
    content = fs.readFileSync(fp, 'utf8');
    done.add(key);
  } else {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    try {
      const r = await fetch(PROXY + rawUrl, { redirect: 'follow', signal: AbortSignal.timeout(30000), headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 20 || /^<(!doctype|html)/i.test(buf.subarray(0, 40).toString('utf8').trim())) throw new Error('内容疑似错误页');
      fs.writeFileSync(fp, buf);
      content = buf.toString('latin1');
      done.add(key); ok++;
    } catch (e) {
      const flat = path.join(ROOT, 'site', key.replace(/[\\/]/g, '_')); // v1 平铺产物兜底
      if (fs.existsSync(flat) && fs.statSync(flat).size > 0) {
        fs.copyFileSync(flat, fp);
        content = fs.readFileSync(fp, 'latin1');
        done.add(key); ok++;
      } else { console.log(`✘ ${key}: ${e.message.slice(0, 40)}`); fail++; urlToKey.set(rawUrl, null); return null; }
    }
  }
  // js 文件：递归抓相对 import；文件内绝对 gh-proxy/raw 链接改写为本站直链（内容原样落盘，路径结构已保留）
  if (/\.js$/i.test(key)) {
    let out = content, changed = false;
    for (const m of out.match(/https:\/\/gh-proxy\.com\/https:\/\/raw\.githubusercontent\.com\/[^"'`\s;)]+/g) || []) {
      const k = await ensure(m);
      if (k) { out = out.split(m).join(BASE + encPath(k)); changed = true; }
    }
    for (const m of out.match(/https:\/\/raw\.githubusercontent\.com\/[^"'`\s;)]+/g) || []) {
      const k = await ensure(PROXY + m);
      if (k) { out = out.split(m).join(BASE + encPath(k)); changed = true; }
    }
    for (const m of out.matchAll(/(?:from\s*|import\s*\(\s*|require\(\s*)['"](\.\/[^'"]+|\.\.\/[^'"]+)['"]/g)) {
      const abs = new URL(m[1], rawUrl);
      if (abs.hostname !== 'raw.githubusercontent.com') continue;
      const k = await ensure(abs.toString());
      if (k) extra++;
    }
    if (changed) fs.writeFileSync(fp, out, 'latin1');
  }
  return urlToKey.get(rawUrl);
}

for (const u of urls) {
  const k = await ensure(u);
  if (k) text = text.split(u).join(BASE + encPath(k));
}
fs.writeFileSync(path.join(ROOT, 'dist/tvbox.json'), text);
fs.writeFileSync(path.join(ROOT, 'site/tvbox.json'), text);
console.log(`✔ 自托管完成：配置内 ${ok} 新增/${urls.length - fail} 改写 | import 依赖补抓 ${extra} | 失败 ${fail} | 残留gh-proxy: ${(text.match(/gh-proxy\.com/g) || []).length} | 目录文件总数: ${[...done].length}`);
