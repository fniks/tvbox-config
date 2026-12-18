// 审计 jar 覆盖率:node scripts/jar_audit.mjs
// 说明 fan.txt 为 guard 加密壳，classes.dex 不含 csp_ 类名，静态扫描对其无效（实际由运行时解密加载）
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist/tvbox.json'), 'utf8'));
const BASE = 'https://raw.githubusercontent.com/qist/tvbox/master/jar/';
const MIRRORS = ['', 'https://ghproxy.net/', 'https://gh-proxy.org/'];

const cspSites = cfg.sites.filter(s => typeof s.api === 'string' && s.api.startsWith('csp_'));
const classes = [...new Set(cspSites.map(s => s.api))];
console.log(`配置中 csp_ 站点 ${cspSites.length} 个，去重后类名 ${classes.length} 个\n`);

function dexClasses(buf) {
  let p = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) if (buf.readUInt32LE(i) === 0x06054b50) { p = i; break; }
  if (p < 0) return null;
  const total = buf.readUInt16LE(p + 10);
  let cd = buf.readUInt32LE(p + 16);
  const out = new Set();
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(cd) !== 0x02014b50) break;
    const method = buf.readUInt16LE(cd + 10), csize = buf.readUInt32LE(cd + 20), nl = buf.readUInt16LE(cd + 28), lho = buf.readUInt32LE(cd + 42);
    const name = buf.toString('utf8', cd + 46, cd + 46 + nl);
    const lnl = buf.readUInt16LE(lho + 26), lel = buf.readUInt16LE(lho + 28);
    const data = buf.subarray(lho + 30 + lnl + lel, lho + 30 + lnl + lel + csize);
    if (/classes\d*\.dex$/.test(name)) {
      const dex = method === 8 ? zlib.inflateRawSync(data) : data;
      for (const m of dex.toString('latin1').matchAll(/csp_[A-Za-z0-9_]{3,40}/g)) out.add(m[0]);
    }
    cd += 46 + nl + buf.readUInt16LE(cd + 30) + buf.readUInt16LE(cd + 32);
  }
  return out;
}

async function get(u) {
  for (const pre of MIRRORS) {
    for (let i = 0; i < 2; i++) {
      try {
        const r = await fetch(pre + u, { signal: AbortSignal.timeout(40000), headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (!r.ok) continue;
        const b = Buffer.from(await r.arrayBuffer());
        if (b.length > 20000) return b;
      } catch { /* 网络抖动，换镜像重试 */ }
    }
  }
  return null;
}

const covered = new Set();
for (const jar of ['fan.txt', 'XYQ.jar', 'spider.jar', 'custom_spider.jar', 'pg_spider.jar', 'XBPQ_upgraded.jar']) {
  const buf = await get(BASE + jar);
  if (!buf) { console.log(`? ${jar.padEnd(20)} 下载失败（网络）`); continue; }
  const set = dexClasses(buf);
  if (!set || !set.size) { console.log(`- ${jar.padEnd(20)} ${(buf.length / 1024 | 0)}KB  guard加密壳/无csp类，静态不可判定`); continue; }
  set.forEach(c => covered.add(c));
  const hit = classes.filter(c => set.has(c)).length;
  console.log(`✔ ${jar.padEnd(20)} ${(buf.length / 1024 | 0)}KB  含csp类 ${set.size} 个，命中配置 ${hit}/${classes.length}`);
}

const miss = classes.filter(c => !covered.has(c));
console.log(`\n静态可见 jar 合计覆盖 ${classes.length - miss.length}/${classes.length} 个类名`);
console.log(`未覆盖 ${miss.length} 个（需依赖 fan.txt guard 运行时解密，或确实失效）:`);
console.log(miss.join(', '));

// 未覆盖类对应的站点按上游 jar 归属汇总
const byJar = {};
for (const s of cspSites.filter(s => miss.includes(s.api))) {
  const k = (s.jar || '全局 fan.txt(guard)').split(';')[0].replace(/^https?:\/\/raw\.githubusercontent\.com\//, '');
  byJar[k] = (byJar[k] || 0) + 1;
}
console.log('\n未覆盖站点 jar 归属:', JSON.stringify(byJar, null, 1));
