// 严格体检：连通但无内容也判死，输出黑名单 cache/dead_blacklist.json 供 build.mjs 剔除
// 用法:node scripts/prune.mjs
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist/tvbox.json'), 'utf8'));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';

async function get(u, timeout = 20000) {
  try {
    const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(timeout), headers: { 'User-Agent': UA } });
    const t = await r.text();
    return { status: r.status, t: t.slice(0, 20000) };
  } catch (e) {
    return { status: 'ERR', t: '', err: (e.cause?.code || e.message || '').slice(0, 30) };
  }
}
function countChannels(t) {
  if (t.includes('#EXTINF')) return (t.match(/#EXTINF/g) || []).length;
  return t.split('\n').filter(l => /^[^,#\s][^,]*,[^\s]/.test(l.trim())).length;
}
function vodItems(t) {
  const m = t.match(/#EXTINF/g); if (m) return m.length;
  if (/<video[\s>]/i.test(t)) return (t.match(/<video[\s>]/gi) || []).length;
  if (/<list[\s>]/i.test(t)) return (t.match(/<name>/gi) || []).length;
  try { const j = JSON.parse(t); return (j.list || j.data || j.result || j.rows || (Array.isArray(j) ? j : [])).length || 0; } catch {}
  const m2 = t.match(/"vod_name"\s*:"[^"]+"/g) || t.match(/"name"\s*:"[^"]+"/g); return m2 ? m2.length : 0;
}

const dead = { siteKeys: [], liveUrls: [], detail: [] };
// 与既有黑名单合并，避免已剔除的死源在下次重建时复活
const BL = path.join(ROOT, 'cache/dead_blacklist.json');
if (fs.existsSync(BL)) {
  try {
    const prev = JSON.parse(fs.readFileSync(BL, 'utf8'));
    dead.siteKeys.push(...(prev.siteKeys || []));
    dead.liveUrls.push(...(prev.liveUrls || []));
    dead.detail.push(...(prev.detail || []));
  } catch { /* 损坏则重建 */ }
}
const seenK = new Set(); dead.siteKeys = dead.siteKeys.filter(k => !seenK.has(k) && seenK.add(k));
const seenU = new Set(); dead.liveUrls = dead.liveUrls.filter(u => !seenU.has(u) && seenU.add(u));
const netIssues = [];

// ---- 直播：必须解析出频道 ----
console.log('== 直播线路 ==');
for (const l of cfg.lives) {
  let r = await get(l.url);
  let ch = r.status === 200 ? countChannels(r.t) : 0;
  if (ch === 0 && r.status === 'ERR') { r = await get(l.url.replace(/^https?:\/\/gh-proxy\.com\//, '')); ch = r.status === 200 ? countChannels(r.t) : 0; }
  if (ch > 0) { console.log(`✔ ${l.name.padEnd(16)} ${ch}频道`); continue; }
  if (r.status === 'ERR') { netIssues.push(l.name + ' (连接失败,暂保留)'); console.log(`? ${l.name.padEnd(16)} 连接失败(${r.err}) 暂保留`); continue; }
  console.log(`✘ ${l.name.padEnd(16)} HTTP ${r.status} 无频道 → 剔除`);
  dead.liveUrls.push(l.url); dead.detail.push({ kind: 'live', name: l.name, why: `HTTP ${r.status}/无频道` });
}

// ---- 点播 ----
console.log('\n== 点播站点 ==');
let okN = 0, cspN = 0;
for (const s of cfg.sites) {
  const api = s.api || '';
  if (api.startsWith('csp_')) { cspN++; continue; } // jar 运行时解析，离线不可测
  if (/\.py($|\?)/.test(api)) { // Python 规则，通用客户端无 py 运行时
    console.log(`✘ ${(s.name || s.key).padEnd(20)} py规则不受支持 → 剔除`);
    dead.siteKeys.push(s.key); dead.detail.push({ kind: 'site', name: s.name, why: 'py运行时不支持' }); continue;
  }
  if (!/^https?:\/\//.test(api)) { console.log(`✘ ${(s.name || s.key).padEnd(20)} api异常:${api.slice(0, 30)} → 剔除`); dead.siteKeys.push(s.key); dead.detail.push({ kind: 'site', name: s.name, why: 'api无效' }); continue; }
  const isJs = /\.js($|\?)/.test(api);
  let r = await get(api);
  // js 规则文件必须拿到代码；接口必须拿到条目
  let good = false, why = '';
  if (r.status === 'ERR') {
    netIssues.push(s.name); why = `连接失败(${r.err})`;
  } else if (r.status !== 200) {
    why = 'HTTP ' + r.status;
  } else if (isJs) {
    good = /function|=>|var |const |class |module\./.test(r.t) && r.t.length > 80; why = good ? '' : 'js内容空/非代码';
  } else {
    const n = vodItems(r.t);
    if (n > 0) good = true;
    else { // 首页无数据时试 ac=list 参数
      const r2 = await get(api + (api.includes('?') ? '&' : '?') + 'ac=list&t=1');
      good = r2.status === 200 && vodItems(r2.t) > 0; why = good ? '' : '接口无内容';
    }
  }
  if (good) { okN++; continue; }
  if (why.startsWith('连接失败')) { netIssues.push(s.name); console.log(`? ${(s.name || s.key).padEnd(20)} ${why} 暂保留`); continue; }
  console.log(`✘ ${(s.name || s.key).padEnd(20)} ${why} → 剔除`);
  dead.siteKeys.push(s.key); dead.detail.push({ kind: 'site', name: s.name, why });
}
console.log(`\n✔ 有效接口站 ${okN} | csp保留 ${cspN} | 网络可疑暂保留 ${netIssues.length} | 剔除 站${dead.siteKeys.length} 直播${dead.liveUrls.length}`);
fs.writeFileSync(path.join(ROOT, 'cache/dead_blacklist.json'), JSON.stringify(dead, null, 2));
console.log('黑名单已写入 cache/dead_blacklist.json');
