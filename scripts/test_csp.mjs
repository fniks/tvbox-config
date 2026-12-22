// 重测 csp 站：正确解压 jar(zip) 内的 classes.dex / .class 后扫描类名，合并回 cache/site_test.json
// 用法: node scripts/test_csp.mjs
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const SITE_DIR = path.join(ROOT, 'site');
const cfg = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'tvbox.json'), 'utf8'));
const BASE = 'https://tvbox-config-kyy5t3a4gd5.qoder.zone/';

function listZipEntries(buf) {
  // 定位 EOCD
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 65558; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('非zip文件');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const loff = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    // 本地头再算数据偏移
    const lnameLen = buf.readUInt16LE(loff + 26);
    const lextraLen = buf.readUInt16LE(loff + 28);
    const dataOff = loff + 30 + lnameLen + lextraLen;
    entries.push({ name, method, csize, dataOff });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readEntry(buf, e) {
  const raw = buf.subarray(e.dataOff, e.dataOff + e.csize);
  return e.method === 0 ? raw : zlib.inflateRawSync(raw);
}

const jarCache = new Map(); // 相对文件名 → Set(csp类名) | 'notzip'
function jarClasses(fname) {
  if (jarCache.has(fname)) return jarCache.get(fname);
  const fp = path.join(SITE_DIR, fname);
  if (!fs.existsSync(fp)) { jarCache.set(fname, null); return null; }
  let names;
  try {
    const buf = fs.readFileSync(fp);
    names = new Set();
    for (const e of listZipEntries(buf)) {
      if (/\.class$/i.test(e.name)) names.add(path.basename(e.name, '.class').replace(/\$.*/, ''));
      else if (/\.dex$/i.test(e.name)) {
        const dex = readEntry(buf, e).toString('latin1');
        // TVBox 内核把 api "csp_X" 反射到 com.github.catvod.spider.X（部分 jar 也放 csp 包或默认包）
        const re = /L(?:com\/github\/catvod\/spider|csp)\/([A-Za-z0-9_$]+);|[L;]csp_([A-Za-z0-9_$]+);/g;
        let m; while ((m = re.exec(dex))) names.add('csp_' + (m[1] || m[2]));
      }
    }
  } catch { jarCache.set(fname, 'notzip'); names = new Set(); }
  jarCache.set(fname, names);
  return names;
}

const results = JSON.parse(fs.readFileSync(path.join(ROOT, 'cache/site_test.json'), 'utf8'));
const rel = u => decodeURIComponent(String(u || cfg.spider).replace(BASE, '').split(';')[0].split('?')[0].split('#')[0].split('$')[0]);
let changed = 0;
const miss = [];
for (const r of results) {
  if (r.status !== 'jar-miss') continue;
  const jarName = rel(r.jar);
  const cls = r.api;
  let found = false, where = '';
  for (const cand of [...new Set([jarName, rel(cfg.spider), ...[...jarCache.keys()], 'jar_fan.txt', 'jar_XYQ.jar', 'jar_pg_spider.jar'])]) {
    if (!cand || cand === 'notzip') continue;
    const set = jarClasses(cand);
    if (set instanceof Set && set.has(cls)) { found = true; where = cand; break; }
  }
  if (found) { r.status = 'ok'; r.note = 'jar含类(' + where + ')'; changed++; }
  else miss.push(`${r.name.slice(0, 26).padEnd(28)} ${cls.padEnd(26)} jar:${jarName}`);
}
console.log(`重测 jar-miss 152 → 修正为 ok: ${changed} | 仍缺失: ${miss.length}`);
miss.forEach(l => console.log('  ✘ ' + l));
// 顺带打印每个 jar 的类数，验证扫描有效
for (const k of jarCache.keys()) if (jarCache.get(k) instanceof Set) console.log(`  jar ${k}: ${jarCache.get(k).size} 个类`);
fs.writeFileSync(path.join(ROOT, 'cache/site_test.json'), JSON.stringify(results, null, 1));
