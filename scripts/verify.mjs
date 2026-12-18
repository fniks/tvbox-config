// 实测接口可用性:node scripts/verify.mjs [--sites N] [--lives] [--misc]
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist/tvbox.json'), 'utf8'));
const argv = process.argv.slice(2);
const has = f => argv.includes(f);
const doAll = !has('--sites') && !has('--lives') && !has('--misc');
const only = flag => doAll || has(flag);
const siteLimit = (() => { const i = argv.indexOf('--sites'); return i < 0 ? 60 : (Number(argv[i + 1]) || 60); })();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

async function probe(u, timeout = 12000) {
  try {
    const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(timeout), headers: { 'User-Agent': UA, 'Accept': '*/*' } });
    const buf = Buffer.from(await r.arrayBuffer().catch(() => new ArrayBuffer(0)));
    return { status: r.status, len: buf.length, head: buf.subarray(0, 3000).toString('utf8') };
  } catch (e) {
    return { status: 'ERR', len: 0, head: (e.cause?.code || e.message || '').slice(0, 40) };
  }
}

// 判定点播首页响应是否含真实条目
function looksLikeVod(t) {
  if (/<list[\s>]/i.test(t) || /<video[\s>]/i.test(t)) return 'xml-ok';
  try {
    const j = JSON.parse(t);
    const n = (j.list || j.data || j.result || j.page || []).length ?? 0;
    if (n > 0) return `json:${n}`;
    if (Array.isArray(j) && j.length) return `json:${j.length}`;
    return 'json-empty';
  } catch { return null; }
}

const rows = [];
async function run(tasks, concurrency = 16) {
  const q = [...tasks]; const out = [];
  const workers = Array.from({ length: Math.min(concurrency, q.length) }, async () => {
    while (q.length) { const t = q.shift(); const r = await t(); out.push(r); }
  });
  await Promise.all(workers);
  return out;
}

if (only('--lives')) {
  console.log('\n===== 直播线路 =====');
  const res = await run(cfg.lives.map(l => async () => {
    const r = await probe(l.url, 18000);
    let ch = 0, kind = '不可用';
    if (r.status === 200) {
      if (r.head.includes('#EXTM3U')) { ch = (r.head.match(/#EXTINF/g) || []).length; kind = 'm3u'; }
      else if (/,.*#/.test(r.head)) { ch = (r.head.match(/#/g) || []).length; kind = 'txt'; }
      else kind = '内容异常';
    } else kind = r.status === 'ERR' ? `连接失败(${r.head})` : `HTTP ${r.status}`;
    return { name: l.name, url: l.url, kind, ch, len: r.len, note: kind.startsWith('连接') ? '' : kind };
  }));
  res.sort((a, b) => b.ch - a.ch);
  for (const r of res) console.log(`${r.ch > 0 ? '✔' : '✘'} ${r.name.padEnd(18)} ${String(r.kind).padEnd(12)} 频道${r.ch ? '≈' + r.ch : '  0'}  ${(r.len / 1024).toFixed(0)}KB  ${r.url.slice(0, 70)}`);
  console.log(`可用 ${res.filter(r => r.ch > 0).length}/${res.length}`);
}

if (only('--misc')) {
  console.log('\n===== jar / EPG / 壁纸 =====');
  const jar = cfg.spider.split(';')[0];
  const jr = await probe(jar, 25000);
  console.log(`${jr.status === 200 && jr.len > 100000 ? '✔' : '✘'} spider jar   HTTP ${jr.status}  ${(jr.len / 1024 / 1024).toFixed(2)}MB  ${jar}`);
  for (const [n, u] of cfg.lives.map(l => [l.name, l.url]).filter(() => false).length ? [] : Object.entries({ 'EPG 112114': cfg.livesEPG, 'EPG 51zmt': 'http://epg.51zmt.top:8000/api/diyp/?ch=CCTV1&date=' + new Date().toISOString().slice(0, 10) })) {
    const r = await probe(u.replace('{name}', 'CCTV1').replace('{date}', new Date().toISOString().slice(0, 10)), 15000);
    const ok = r.status === 200 && (r.head.includes('<site') || r.head.includes('{') || r.head.includes('<?xml'));
    console.log(`${ok ? '✔' : '✘'} ${n.padEnd(12)} HTTP ${r.status}  ${(r.len / 1024).toFixed(1)}KB`);
  }
}

if (only('--sites')) {
  console.log(`\n===== 点播站点（抽测 ${siteLimit} 个可直连 API，共 ${cfg.sites.length} 个） =====`);
  const direct = cfg.sites.filter(s => typeof s.api === 'string' && /^https?:\/\//.test(s.api) && !s.api.includes('csp_') && !s.api.includes('json://') && !s.api.includes('py://') && !/\.(js|jsp)\b/.test(s.api));
  const jsShell = cfg.sites.filter(s => typeof s.api === 'string' && /\.(js|jsp)\b/.test(s.api)).length;
  console.log(`可直连测试 ${direct.length} 个；另有 ${jsShell} 个 JS 爬虫壳站点须在客户端内运行，无法离线判定`);
  const sample = direct.slice(0, siteLimit);
  const res = await run(sample.map(s => async () => {
    let u = s.api;
    if (!u.includes('?')) u += (u.includes('?') ? '' : '?') + 'ac=videolist&apipage=2&pagetab=1';
    else if (!/ac=|extend|pg=/.test(u)) u += '&ac=videolist';
    const r = await probe(u, 13000);
    const mark = r.status === 200 ? (looksLikeVod(r.head) || '200但无条目') : (r.status === 'ERR' ? `连接失败:${r.head}` : `HTTP ${r.status}`);
    return { key: s.key, name: s.name, mark, len: r.len, type: s.type };
  }));
  res.sort((a, b) => (/^\d+:|xml-ok/.test(a.mark) ? 0 : 1) - (/^\d+:|xml-ok/.test(b.mark) ? 0 : 1));
  for (const r of res) console.log(`${/^(json:|xml-ok|\d+:)/.test(r.mark) ? '✔' : '✘'} ${(r.name || r.key).padEnd(16).slice(0, 16)} t${r.type} ${String(r.mark).padEnd(14)} ${(r.len / 1024).toFixed(0)}KB`);
  const okN = res.filter(r => /^(json:|xml-ok|\d+:)/.test(r.mark)).length;
  console.log(`\n抽测可用 ${okN}/${res.length}（${(okN / res.length * 100).toFixed(0)}%）· 全量 ${cfg.sites.length} 站中 type1/0 为客户端内置解析，未直连测试`);
}
