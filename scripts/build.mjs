// 合并社区合集，生成个人 TVBox 主接口:node scripts/build.mjs
// 抓取失败时自动回退到 cache/ 下的缓存副本
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const UPSTREAMS = JSON.parse(fs.readFileSync(path.join(ROOT, 'upstreams.json'), 'utf8'));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

// 去掉 // 行注释与 /* */ 块注释（TVBox 上游配置常混入 JS 注释）
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map(line => {
      let out = '', inStr = false, esc = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (inStr) {
          out += c;
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === '"') inStr = false;
          continue;
        }
        if (c === '"') { inStr = true; out += c; continue; }
        if (c === '/' && line[i + 1] === '/') break;
        out += c;
      }
      return out;
    })
    .join('\n')
    .replace(/,(\s*[}\]])/g, '$1');
}

function parseJsonLenient(text) {
  try { return JSON.parse(text); }
  catch { return JSON.parse(stripComments(text)); }
}

function absolutize(s, base) {
  if (typeof s !== 'string') return s;
  if (s.startsWith('./') || s.startsWith('../')) return new URL(s, base).href;
  return s;
}

async function fetchConfig(entry) {
  const cacheFile = path.join(ROOT, 'cache', entry.cache);
  try {
    const res = await fetch(entry.url, { redirect: 'follow', signal: AbortSignal.timeout(30000), headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    if (text.length > 200) fs.writeFileSync(cacheFile, text);
    return { json: parseJsonLenient(text), base: entry.url };
  } catch (e) {
    console.warn(`  ! ${entry.name} 抓取失败(${e.message})，使用缓存`);
    return { json: parseJsonLenient(fs.readFileSync(cacheFile, 'utf8')), base: entry.baseUrl ?? entry.url };
  }
}

const DROP_LIVE_HOSTS = ['agit.ai', 'home.jundie.top', '127.0.0.1', 'ghp.ci'];
const DROP_LIVE_URLS = ['我不是.肥猫.live/TV/tvzb.txt', 'lystv/short'];
const DROP_SITE_NAME = /(少儿|儿童|启蒙|听书|评书|相声|教育|体育|看球|球迷|Jrs|篮球|足球|广播|电台|FM)/i;
const DROP_LIVE_NAME = /(体育|电台|广播|少儿|教育)/;

// 上游 jar 地址已 404 的站点回退到全局 jar，避免客户端拉包卡死
const DROP_SITE_JAR_HOSTS = ['home.jundie.top'];

// moeyy 镜像已不可靠，统一还原为 raw 直连
function normalizeLive(u) {
  return u.replace(/^https?:\/\/github\.moeyy\.xyz\//, '');
}

const out = {
  spider: '',
  sites: [], siteKeys: new Set(), siteNames: new Set(),
  lives: new Map(),
  parses: [], parseNames: new Set(),
  flags: new Set(),
  hosts: [],
};

for (const entry of UPSTREAMS.jsonSources) {
  console.log(`· ${entry.name}`);
  const { json, base } = await fetchConfig(entry);
  const upstreamSpider = json.spider ? absolutize(json.spider, base) : '';
  if (!out.spider && upstreamSpider) out.spider = upstreamSpider;

  for (const s of json.sites ?? []) {
    if (!s.key || out.siteKeys.has(s.key)) continue;
    if (DROP_SITE_NAME.test(s.name || '')) continue;
    out.siteKeys.add(s.key);
    s.api = absolutize(s.api, base);
    s.jar = absolutize(s.jar, base);
    // 类型3站点的爬虫类可能只存在于其上游自己的 jar 中：
    // 用站点级 jar 字段回指上游 jar（新版内核支持，老内核忽略后走全局 jar）
    if (s.type === 3 && !s.jar && upstreamSpider && upstreamSpider !== out.spider) s.jar = upstreamSpider;
    if (s.jar && DROP_SITE_JAR_HOSTS.some(h => s.jar.includes(h))) delete s.jar;
    if (s.extras && typeof s.extras === 'string') s.extras = absolutize(s.extras, base);
    let name = s.name || s.key;
    if (out.siteNames.has(name)) name = `${name}·${s.key.slice(0, 8)}`;
    out.siteNames.add(name);
    s.name = name;
    out.sites.push(s);
  }

  for (const l of json.lives ?? []) {
    if (!l.url) continue; // 跳过内嵌频道，保持主文件精简
    if (DROP_LIVE_NAME.test(l.name || '')) continue;
    const u = normalizeLive(absolutize(l.url, base));
    if (DROP_LIVE_HOSTS.some(h => u.includes(h))) continue;
    if (DROP_LIVE_URLS.some(h => u.includes(h))) continue;
    const key = u.replace(/^https?:\/\//, '');
    if (!out.lives.has(key)) out.lives.set(key, { name: (l.name || '直播').slice(0, 20), type: 0, url: u });
  }

  for (const p of json.parses ?? []) {
    const k = p.name || p.url;
    if (!k || out.parseNames.has(k)) continue;
    out.parseNames.add(k);
    out.parses.push(p);
  }
  (json.flags ?? []).forEach(f => out.flags.add(f));
  (json.hosts ?? []).forEach(h => out.hosts.push(h));
}

const EPG = 'https://epg.112114.xyz/?ch={name}&date={date}';
for (const l of UPSTREAMS.liveSources) {
  if (DROP_LIVE_NAME.test(l.name || '')) continue;
  if (!out.lives.has(l.url.replace(/^https?:\/\//, ''))) out.lives.set(l.url.replace(/^https?:\/\//, ''), l);
}

const final = {
  "spider": out.spider,
  "sites": out.sites,
  "lives": [...out.lives.values()].map(l => ({ epg: EPG, ...l })),
  "parses": out.parses.slice(0, 20),
  "flags": [...out.flags],
  "hosts": out.hosts,
};

fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'dist/tvbox.json'), JSON.stringify(final, null, 2));
console.log(`\n✔ dist/tvbox.json  站点 ${final.sites.length} | 直播线路 ${final.lives.length} | 解析 ${final.parses.length}`);
