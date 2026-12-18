// 检测上游社区合集地址可用性:node scripts/check.mjs
const JSON_UPSTREAMS = [
  ['饭太硬', 'http://www.饭太硬.tv/tv'],
  ['饭太硬备用', 'http://www.饭太硬.com/tv/'],
  ['肥猫', 'http://肥猫.com/'],
  ['肥猫备用', 'http://我不是.肥猫.live/'],
  ['巧技', 'http://cdn.qiaoji8.com/tvbox.json'],
  ['香雅情XYQ', 'https://raw.githubusercontent.com/xyq254245/xyqonlinerule/main/XYQTVBox.json'],
  ['俊哥Top98', 'http://home.jundie.top:81/top98.json'],
  ['OK大佬', 'http://ok321.top/tv'],
  ['海棠盒', 'http://yuan.haitangw.net/box/'],
  ['春盈天下', 'https://盒子迷.top/春盈天下'],
  ['唐三', 'http://xvx.app/ai/'],
  ['摸鱼', 'http://152.136.125.215:809/u/007.json'],
];

const LIVE_UPSTREAMS = [
  ['iptv-org 中国大陆', 'https://iptv-org.github.io/iptv/countries/cn.m3u'],
  ['杨高明-卫星', 'https://raw.githubusercontent.com/YanG-1121/m3u/main/satelliteIP.m3u'],
  ['杨高明-主表', 'https://raw.githubusercontent.com/YanG-1121/m3u/main/XX.m3u'],
  ['Yoursmile7直播', 'https://agit.ai/Yoursmile7/TVBox/raw/branch/master/live.txt'],
  ['俊哥直播', 'http://home.jundie.top:81/Cat/tv/live.txt'],
];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 TVBoxCheck/1.0';

async function probe(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 20000);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: ac.signal, headers: { 'User-Agent': UA } });
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.subarray(0, 4096).toString('utf8');
    let kind = 'unknown';
    if (text.trimStart().startsWith('{') || text.trimStart().startsWith('[')) kind = 'json';
    else if (text.includes('#EXTM3U')) kind = 'm3u';
    else if (/^[^,]+,[^,]+#/.test(text)) kind = 'tv-txt';
    return { status: res.status, kind, size: buf.length };
  } catch (e) {
    return { status: 'ERR', kind: e.message.slice(0, 60), size: 0 };
  } finally {
    clearTimeout(t);
  }
}

for (const group of [['JSON 配置源', JSON_UPSTREAMS], ['直播源', LIVE_UPSTREAMS]]) {
  console.log(`\n== ${group[0]} ==`);
  for (const [name, url] of group[1]) {
    const r = await probe(url);
    console.log(`${r.status === 200 || r.status === 302 ? 'OK ' : '-- '} ${name.padEnd(14)} ${r.status} ${r.kind} ${r.size}B  ${url}`);
  }
}
