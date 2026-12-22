// 全量站点体检：逐站测试并输出 cache/site_test.json（build.mjs 之后、selfhost 产物 site/ 上跑）
// 用法: node scripts/test_sites.mjs
// 判定规则：
//  - http采集站(type 0/1): 请求 api?ac=list，JSON/XML 有 list/class → ok；200但无内容/解析失败 → empty；非200/超时 → dead
//  - csp站(type 3): 归属 jar(jar字段或全局spider)本地文件存在 且 dex 含 Lcsp_Xxx; 类名 → ok，否则 jar-miss
//  - js站: api 文件 200、>200字节、非错误页、去 ESM 语法后 SyntaxError 检查 → ok
//  - ext 为 JSON 规则的站: 额外验证 ext 可 fetch 且 JSON 可解析
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const SITE_DIR = path.join(ROOT, 'site');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const cfg = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'tvbox.json'), 'utf8'));
const BASE = 'https://tvbox-config-kyy5t3a4gd5.qoder.zone/';

const jarCache = new Map(); // 本地 jar 文件 → dex 内 csp 类名集合
async function jarClasses(u) {
  if (jarCache.has(u)) return jarCache.get(u);
  const fname = decodeURIComponent(u.replace(BASE, '').split(';')[0].split('?')[0].split('#')[0]);
  const fp = path.join(SITE_DIR, fname);
  if (!fs.existsSync(fp)) { jarCache.set(u, null); return null; }
  const buf = fs.readFileSync(fp);
  const s = buf.toString('latin1');
  const names = new Set();
  const re = /Lcsp_([A-Za-z0-9_$\u0080-\uFFFF]+);/g;
  let m; while ((m = re.exec(s))) names.add('csp_' + m[1]);
  jarCache.set(u, names);
  return names;
}

async function probe(u, timeout = 15000) {
  const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(timeout), headers: { 'User-Agent': UA } });
  const text = await r.text();
  return { status: r.status, text };
}

function isErrPage(t) { return /^\s*<(!doctype|html)/i.test(t) && /404|not found|error|出售|停车/i.test(t.slice(0, 2000)); }

async function testHttpSite(s) {
  const sep = s.api.includes('?') ? '&' : '?';
  try {
    const { status, text } = await probe(s.api + sep + 'ac=list');
    if (status >= 400) return [status >= 500 ? 'dead' : 'empty', `HTTP ${status}`];
    if (!text || text.length < 10 || isErrPage(text)) return ['empty', `响应${text.length}B疑似错误页`];
    let n = 0;
    try { const j = JSON.parse(text); n = (j.class || j.list || []).length; }
    catch { n = (text.match(/<(dt|video)[\s>]/gi) || []).length; }
    return n > 0 ? ['ok', `${n}项`] : ['empty', '连通但无列表'];
  } catch (e) { return ['dead', (e.cause?.code || e.message || '').slice(0, 30)]; }
}

async function testJsSite(s) {
  try {
    const { status, text } = await probe(s.api);
    if (status >= 400) return ['dead', `HTTP ${status}`];
    if (text.length < 200 || isErrPage(text)) return ['empty', `规则${text.length}B`];
    try { new vm.Script(text.replace(/^\s*(import|export)\s/gm, '// $1 ')); }
    catch (e) { return ['empty', '语法异常:' + e.message.slice(0, 30)]; }
    return ['ok', `${(text.length / 1024).toFixed(0)}KB`];
  } catch (e) { return ['dead', (e.cause?.code || e.message || '').slice(0, 30)]; }
}

async function testCspSite(s) {
  const cls = s.api;
  const ju = s.jar || cfg.spider;
  const classes = ju ? await jarClasses(ju) : (cfg.spider ? await jarClasses(cfg.spider) : null);
  if (classes === null) return ['dead', 'jar文件缺失:' + (ju || '').split('/').pop().slice(0, 30)];
  if (classes && classes.has(cls)) return ['ok', 'jar含类'];
  if (classes === null && !ju) return ['dead', '无jar'];
  return ['jar-miss', cls + ' 不在 ' + (ju || '').split('/').pop().slice(0, 24)];
}

async function testExt(s) {
  if (typeof s.ext !== 'string' || !/^https?:\/\//.test(s.ext) || s.ext.endsWith('.js')) return;
  if (!/\.json/i.test(s.ext.split('?')[0].split('#')[0].split('$')[0])) return;
  try {
    const { status, text } = await probe(s.ext);
    if (status >= 400) s._extNote = `ext HTTP ${status}`;
    else { JSON.parse(text); }
  } catch (e) { s._extNote = 'ext异常:' + (e.cause?.code || e.message || '').slice(0, 20); }
}

const results = [];
let i = 0;
async function runOne(s) {
  let st, note;
  if (/^csp_/.test(s.api)) [st, note] = await testCspSite(s);
  else if (/\.js($|\?)/.test(s.api.split('$')[0])) [st, note] = await testJsSite(s);
  else if (s.type === 0 || s.type === 1) [st, note] = await testHttpSite(s);
  else [st, note] = ['skip', 'type ' + s.type];
  if (st !== 'dead' && st !== 'jar-miss') await testExt(s);
  if (s._extNote) { note += ' | ' + s._extNote; if (/异常|HTTP/.test(s._extNote) && st === 'ok') st = 'empty'; }
  results.push({ key: s.key, name: s.name, api: s.api, jar: s.jar || '', ext: typeof s.ext === 'string' ? s.ext : '', status: st, note });
  process.stdout.write(`[${++i}/${cfg.sites.length}] ${st.padEnd(8)} ${s.name.slice(0, 24).padEnd(26)} ${note}\n`);
}
const pool = 10;
for (let c = 0; c < cfg.sites.length; c += pool) {
  await Promise.all(cfg.sites.slice(c, c + pool).map(runOne));
}

const by = st => results.filter(r => r.status === st);
fs.writeFileSync(path.join(ROOT, 'cache/site_test.json'), JSON.stringify(results, null, 1));
console.log(`\n=== 汇总 ok:${by('ok').length} empty:${by('empty').length} dead:${by('dead').length} jar-miss:${by('jar-miss').length} skip:${by('skip').length} / ${results.length} ===`);
