// FongMi 适配：全局 spider 换明文 jar_pg_spider，剔除仅存在于饭太硬 guard jar 的 csp 站
// 背景：jar_fan.txt 是 ftyguard 壳 jar（38KB dex + 加密 .guard + 原生 .so），FongMi 5.x 无 ftyguard 运行时，加载必报"爬虫加载失败"
// 用法: node scripts/fongmi.mjs  （在 build.mjs + selfhost.mjs 之后运行，直接改写 site/tvbox.json 并同步 dist/ 与 lite）
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const SITE_DIR = path.join(ROOT, 'site');
const BASE = 'https://tvbox-config-kyy5t3a4gd5.qoder.zone/';

function jarClasses(file) {
  const buf = fs.readFileSync(path.join(SITE_DIR, file));
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) { if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; } }
  let p = buf.readUInt32LE(eocd + 16);
  const n = buf.readUInt16LE(eocd + 10);
  const set = new Set();
  for (let k = 0; k < n; k++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), cmtLen = buf.readUInt16LE(p + 32), loff = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    if (/\.dex$/i.test(name)) {
      const ll = buf.readUInt16LE(loff + 26), le = buf.readUInt16LE(loff + 28);
      const dex = (method === 0 ? buf.subarray(loff + 30 + ll + le, loff + 30 + ll + le + csize) : zlib.inflateRawSync(buf.subarray(loff + 30 + ll + le, loff + 30 + ll + le + csize))).toString('latin1');
      const re = /L(?:com\/github\/catvod\/spider|csp)\/([A-Za-z0-9_$.]+);/g;
      let m; while ((m = re.exec(dex))) set.add('csp_' + m[1]);
    }
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return set;
}

const md5 = f => crypto.createHash('md5').update(fs.readFileSync(path.join(SITE_DIR, f))).digest('hex');

const pg = jarClasses('jar_pg_spider.jar');
const xyq = jarClasses('jar_XYQ.jar');
const PG_URL = BASE + 'jar_pg_spider.jar;md5;' + md5('jar_pg_spider.jar');
const XYQ_URL = BASE + 'jar_XYQ.jar;md5;' + md5('jar_XYQ.jar');

const j = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'tvbox.json'), 'utf8'));
const before = j.sites.length;
const dropped = [];
j.sites = j.sites.filter(s => {
  if (!/^csp_/.test(s.api)) return true;
  if (pg.has(s.api)) { delete s.jar; return true; }
  if (xyq.has(s.api)) { s.jar = XYQ_URL; return true; }
  dropped.push(`${s.name}(${s.api})`);
  return false;
});
j.spider = PG_URL;
// 已删站点的 ext 规则 json 保留在 site/（无害），但解析里若引用 fan jar 的 type3 保持 Demo/Web 内置，无需处理

fs.writeFileSync(path.join(SITE_DIR, 'tvbox.json'), JSON.stringify(j, null, 2));
fs.writeFileSync(path.join(ROOT, 'dist', 'tvbox.json'), JSON.stringify(j, null, 2));

const liteSrc = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'tvbox-lite.json'), 'utf8'));
const keys = new Set(liteSrc.sites.map(s => s.key));
const liteSites = j.sites.filter(s => keys.has(s.key));
const lite = { ...j, sites: liteSites, lives: [] };
fs.writeFileSync(path.join(SITE_DIR, 'tvbox-lite.json'), JSON.stringify(lite, null, 2));
fs.writeFileSync(path.join(ROOT, 'dist', 'tvbox-lite.json'), JSON.stringify(lite, null, 2));

console.log(`✔ FongMi 适配：全局spider=jar_pg_spider.jar(271类) | 站点 ${before}→${j.sites.length} | lite ${liteSites.length}`);
console.log('剔除的 fan-guard-only 站:', dropped.join('、') || '无');
