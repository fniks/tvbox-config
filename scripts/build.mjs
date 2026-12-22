// 合并社区合集，生成个人 TVBox 主接口:node scripts/build.mjs
// 抓取失败时自动回退到 cache/ 下的缓存副本
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url)) + '/..';
const UPSTREAMS = JSON.parse(fs.readFileSync(path.join(ROOT, 'upstreams.json'), 'utf8'));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

// prune.mjs 产出的死源黑名单（连通但无内容 / 404 / py 不受支持）
let BLACKLIST = { siteKeys: [], liveUrls: [] };
try { BLACKLIST = JSON.parse(fs.readFileSync(path.join(ROOT, 'cache/dead_blacklist.json'), 'utf8')); } catch { /* 首次构建无黑名单 */ }
const DEAD_KEYS = new Set(BLACKLIST.siteKeys || []);
const bareUrl = u => u.replace(/^https?:\/\/(gh-proxy\.com|ghproxy\.net|gh-proxy\.org|github\.moeyy\.xyz)\//, '').replace(/^https?:\/\//, '');
const DEAD_LIVES = new Set((BLACKLIST.liveUrls || []).map(bareUrl));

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
const DROP_SITE_NAME = /(少儿|儿童|启蒙|听书|评书|相声|教育|体育|看球|球迷|Jrs|篮球|足球|广播|电台|FM|音乐|MV|演唱会|DJ|歌曲|酷奇|有声|课堂|教学|小学|初中|高中|幼儿|兔小贝|播视童趣|急救|┃回放|┃电视|┃直播|^直播$|┃书籍|┃小说|┃音频|^酷狗$|^酷奇$|读书|有声书)/i;
const DROP_SITE_KEYS_EXACT = [/^请勿信/, /神秘的哥哥们/, /^lf_js_lf_live$/, /^酷狗$/, /^AliShareEBook$/, /^csp_Kugou$/i, /EBook$/i, /^直播/, /直播\[js\]$/];
const DROP_LIVE_NAME = /(体育|电台|广播|少儿|教育)/;

// 上游 jar 域名已死（404 / 过期挂出售 / 超时）：摸鱼 .top 失联、.com 已是出售页、俊哥 jar 404
const DEAD_JAR_HOSTS = ['我不是.摸鱼儿.top', '我不是.摸鱼儿.com', 'home.jundie.top', 'ghp.ci', 'agit.ai'];
// 全局 fan jar 实际支持的 csp 类名（合并过程中累积，静态无法枚举 guard jar）
const FAN_CLASSES = new Set();
// 接口指纹去重：api+ext+jar 完全相同的站点只留第一个（XYQHiker 等类按 ext 区分，不会误删）
const DUP_SEEN = new Set();

// 国内移动网络对 raw.githubusercontent.com 普遍不通，运行时 URL 统一套单一镜像
const GH_MIRROR = 'https://gh-proxy.com/';
const MIRROR_PREFIX = /^https?:\/\/(gh-proxy\.com|ghproxy\.net|gh-proxy\.org|github\.moeyy\.xyz)\/(https?:\/\/)?/;
function cn(u) {
  if (typeof u !== 'string' || !u) return u;
  const bare = u.replace(MIRROR_PREFIX, '');
  // 仅对 github raw 套镜像；csp_类名、直连域名等原样返回
  if (!bare.includes('raw.githubusercontent.com')) return u;
  const fixed = /^https?:\/\//.test(bare) ? bare : 'https://' + bare.replace(/^\/+/, '');
  return GH_MIRROR + fixed;
}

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
    if (!s.key || out.siteKeys.has(s.key) || DEAD_KEYS.has(s.key)) continue;
    if (DROP_SITE_NAME.test(s.name || '')) continue;
    if (DROP_SITE_KEYS_EXACT.some(r => r.test(s.name || '') || r.test(s.key || ''))) continue;
    out.siteKeys.add(s.key);
    s.api = cn(absolutize(s.api, base));
    // 类型3站点的爬虫类可能只存在于其上游自己的 jar 中：站点级 jar 回指上游 jar（新版内核支持，老内核忽略后走全局 jar）
    let effJar = absolutize(s.jar, base) || (s.type === 3 && upstreamSpider && upstreamSpider !== out.spider ? upstreamSpider : '');
    if (effJar && DEAD_JAR_HOSTS.some(h => effJar.includes(h))) {
      // jar 域名已死：类名在全局 fan jar 里(或js站)可去 jar 保留，否则必死剔除
      if (/^csp_/.test(s.api) && !FAN_CLASSES.has(s.api)) {
        console.log(`✘ ${(s.name || s.key).padEnd(20)} jar域名失效且类不在全局jar → 剔除`);
        continue;
      }
      effJar = '';
    }
    if (effJar) s.jar = cn(effJar); else delete s.jar;
    if (s.extras && typeof s.extras === 'string') s.extras = cn(absolutize(s.extras, base));
    // XYQ 系规则挂在 ext 字段（./XYQHiker/xx.json），必须同样绝对化+套镜像，否则站点刷不出内容
    if (s.ext && typeof s.ext === 'string') s.ext = cn(absolutize(s.ext, base));
    // ext 指向已死域名（摸鱼 api 等）→ 数据源失效，剔除整站
    if (typeof s.ext === 'string' && DEAD_JAR_HOSTS.some(h => s.ext.includes(h))) {
      console.log(`✘ ${(s.name || s.key).padEnd(20)} ext数据源已失效 → 剔除`);
      continue;
    }
    let name = s.name || s.key;
    if (out.siteNames.has(name)) name = `${name}·${s.key.slice(0, 8)}`;
    const extKey = [s.ext, s.extras].map(v => typeof v === 'string' ? v : v ? JSON.stringify(v) : '').join('|');
    const dupKey = `${s.api}|${extKey}|${s.jar || ''}`;
    if (DUP_SEEN.has(dupKey)) { console.log(`⧉ ${(s.name || s.key).padEnd(20)} 接口与已有站重复 → 跳过`); continue; }
    DUP_SEEN.add(dupKey);
    out.siteNames.add(name);
    s.name = name;
    if (/^csp_/.test(s.api) && !s.jar) FAN_CLASSES.add(s.api);
    out.sites.push(s);
  }

  for (const l of json.lives ?? []) {
    if (!l.url) continue; // 跳过内嵌频道，保持主文件精简
    if (DROP_LIVE_NAME.test(l.name || '')) continue;
    const u = normalizeLive(absolutize(l.url, base));
    if (DROP_LIVE_HOSTS.some(h => u.includes(h))) continue;
    if (DROP_LIVE_URLS.some(h => u.includes(h))) continue;
    const key = u.replace(/^https?:\/\//, '');
    if (DEAD_LIVES.has(bareUrl(u))) continue;
    if (!out.lives.has(key)) out.lives.set(key, { name: (l.name || '直播').slice(0, 20), type: 0, url: u });
  }

  for (const p of json.parses ?? []) {
    const k = p.name || p.url;
    if (!k || out.parseNames.has(k)) continue;
    out.parseNames.add(k);
    if (p.url) p.url = cn(p.url);
    out.parses.push(p);
  }
  (json.flags ?? []).forEach(f => out.flags.add(f));
  (json.hosts ?? []).forEach(h => out.hosts.push(h));
}

// ---- 追加独立维护的优质直播源 ----
for (const l of UPSTREAMS.liveSources) {
  if (DROP_LIVE_NAME.test(l.name || '')) continue;
  if (DEAD_LIVES.has(bareUrl(l.url))) continue;
  if (!out.lives.has(l.url.replace(/^https?:\/\//, ''))) out.lives.set(l.url.replace(/^https?:\/\//, ''), l);
}

// 直播总开关：false 时不输出直播线路，且剔除直播类站点（虎牙/斗鱼等）
const INCLUDE_LIVES = false;

const EPG = 'https://epg.112114.xyz/?ch={name}&date={date}';

// ---- 站点分类 ----
const CAT_ORDER = ['官源', '影视', '动漫', '短剧', '采集', '磁力·网盘', '直播', '搜索', '工具'];
const CAT_RULES = [
  ['工具', s => /配置|推送|本地视频|全速启动|辅助|我的云盘/.test(s.name)],
  ['官源', s => /官源|爱奇艺|腾讯|优酷|芒果|央视|1905|咪咕|360(影视|┃)|^360$|CCTV/i.test(s.name)],
  ['动漫', s => /动漫|日漫|樱花|异界|曼波|稀饭|NyaFun|DFun|番追/i.test(s.name)],
  ['短剧', s => /短剧|短视|星芽|偷乐/.test(s.name)],
  ['采集', s => /采集|DRPY|drpy/i.test(s.name)],
  ['磁力·网盘', s => /盘|夸父|阿狸|磁力|Seed|6V|MP4|Alist|AList|云搜|宜搜|AliPS|UP云|资源|至臻|趣盘|团长|天翼|仓鼠|纸条|┃4K|玩偶/i.test(s.name)],
  ['直播', s => /┃直播|直播\(|\bLive\b|虎牙|斗鱼|JustLive|哔哩直播|好趣|戏曲|娱乐|轮播/i.test(s.name)],
  ['搜索', s => /搜搜|\(搜索\)|豆瓣|聚合搜|预告|荐影/i.test(s.name)],
];
function category(s) {
  for (const [c, f] of CAT_RULES) if (f(s)) return c;
  return '影视';
}

// ---- 直播线路排序：综合在前，轮播居中，特色在后 ----
const LIVE_RANK = n => /综合|ipv4|ipv6|IPTV|iptv|中国|电视|Kimentanm|Ray|Supprise|YueChan|初秋语|范明明/i.test(n) ? 0 : /一起看|轮播/.test(n) ? 1 : 2;

const final = {
  "spider": cn(out.spider),
  "sites": (() => {
    out.sites.forEach(s => {
      s._cat = category(s);
      if (!s.name.includes('┃')) s.name = `${s._cat}┃${s.name}`;
    });
    const keep = INCLUDE_LIVES ? out.sites : out.sites.filter(s => s._cat !== '直播');
    return keep.sort((a, b) => CAT_ORDER.indexOf(a._cat) - CAT_ORDER.indexOf(b._cat)).map(({ _cat, ...s }) => s);
  })(),
  "lives": INCLUDE_LIVES ? [...out.lives.values()].sort((a, b) => LIVE_RANK(a.name) - LIVE_RANK(b.name)).map(l => ({ epg: EPG, ...l, url: cn(l.url) })) : [],
  "parses": out.parses.slice(0, 20),
  "flags": [...out.flags],
  "hosts": out.hosts,
};

fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'dist/tvbox.json'), JSON.stringify(final, null, 2));
console.log(`\n✔ dist/tvbox.json  站点 ${final.sites.length} | 直播线路 ${final.lives.length} | 解析 ${final.parses.length}`);
