// 分析各上游的 jar(spider) 归属与 csp 站点重合度，为"只保留全局 jar 支持的 csp 站"提供依据
// 用法: node scripts/jar_scope.mjs
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map(line => {
      let out = '', inStr = false, esc = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (inStr) { out += c; if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') { inStr = true; out += c; continue; }
        if (c === '/' && line[i + 1] === '/') break;
        out += c;
      }
      return out;
    })
    .join('\n')
    .replace(/,(\s*[}\]])/g, '$1');
}
const parse = t => { try { return JSON.parse(t); } catch { return JSON.parse(stripComments(t)); } };

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist/tvbox.json'), 'utf8'));
const ups = JSON.parse(fs.readFileSync(path.join(ROOT, 'upstreams.json'), 'utf8'));

const bySource = new Map(); // key -> {source, name, api}
for (const entry of ups.jsonSources) {
  let j;
  try { j = parse(fs.readFileSync(path.join(ROOT, 'cache', entry.cache), 'utf8')); } catch { console.log(entry.cache, '读取失败'); continue; }
  const spider = (j.spider || '').split('/').pop().split(';')[0];
  const csp = (j.sites || []).filter(s => /^csp_/.test(s.api || ''));
  console.log(`${entry.name.padEnd(16)} jar:${(spider || '无').padEnd(22)} csp:${String(csp.length).padStart(3)} 总站:${j.sites?.length || 0} 自带站点级jar:${(j.sites || []).filter(s => s.jar).length}`);
  for (const s of (j.sites || [])) if (!bySource.has(s.key)) bySource.set(s.key, { source: entry.name, spider, name: s.name, api: s.api });
}

// 当前配置中的 csp 站按来源分布 + 类名重合
const fanCsp = new Set([...bySource.values()].filter(v => v.source.includes('饭太硬') && /^csp_/.test(v.api)).map(v => v.api));
const cspInCfg = cfg.sites.filter(s => /^csp_/.test(s.api || ''));
const stat = {};
let kept = 0, risky = 0;
for (const s of cspInCfg) {
  const info = bySource.get(s.key);
  const src = info ? info.source : '未知';
  stat[src] = (stat[src] || 0) + 1;
  if (fanCsp.has(s.api)) kept++; else risky++;
}
console.log('\n当前配置 csp 站来源分布:', stat);
console.log(`类名在饭太硬jar出现(安全): ${kept} | 仅存在于其它上游(高风险): ${risky}`);
