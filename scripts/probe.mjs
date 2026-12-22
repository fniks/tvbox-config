// 候选上游探测：格式识别 + 站点/直播/解析计数 + jar 归属，用于决定是否并入 upstreams.json
// 用法: node scripts/probe.mjs
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const GH = 'https://gh-proxy.com/https://raw.githubusercontent.com/qist/tvbox/master/';
const CANDIDATES = [
  ['qist-0825', GH + '0825.json'],
  ['qist-0826', GH + '0826.json'],
  ['qist-0827', GH + '0827.json'],
  ['qist-9918', GH + '9918.json'],
  ['qist-js', GH + 'js.json'],
  ['qist-jsm', GH + 'jsm.json'],
  ['qist-xiaosa', GH + 'xiaosa/api.json'],
  ['OK(jihulab)', 'https://jihulab.com/okcaptain/kko/-/raw/main/ok.txt'],
  ['巧技', 'http://cdn.qiaoji8.com/tvbox.json'],
  ['王二小', 'http://tvbox.王二小放牛娃.xyz/'],
  ['小盒子4K', 'http://xhztv.top/4k.json'],
  ['采妮丝', 'https://tvbox.cainisi.cf'],
];
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').map(line => {
      let out = '', inStr = false, esc = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (inStr) { out += c; if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') { inStr = true; out += c; continue; }
        if (c === '/' && line[i + 1] === '/') break;
        out += c;
      }
      return out;
    }).join('\n').replace(/,(\s*[}\]])/g, '$1');
}
for (const [name, u] of CANDIDATES) {
  try {
    const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'User-Agent': UA } });
    const t = await r.text();
    let j = null;
    try { j = JSON.parse(t); } catch { try { j = JSON.parse(stripComments(t)); } catch {} }
    if (j && j.sites) {
      const csp = (j.sites || []).filter(s => /^csp_/.test(s.api || '')).length;
      const js = (j.sites || []).filter(s => /\.js($|\?)/.test(s.api || '')).length;
      console.log(`✔ ${name.padEnd(12)} JSON | 站${String(j.sites.length).padStart(3)} (csp${csp}/js${js}) | 直播${(j.lives || []).length} | 解析${(j.parses || []).length} | jar:${(j.spider || '无').split('/').pop().slice(0, 28)}`);
    } else if (/EXTINF|^csp|,#/i.test(t.slice(0, 500)) || t.includes('m3u')) {
      console.log(`~ ${name.padEnd(12)} 直播列表格式 (${t.split('\n').length}行)，非完整配置`);
    } else {
      console.log(`✘ ${name.padEnd(12)} HTTP ${r.status} | 前60字: ${t.slice(0, 60).replace(/\n/g, ' ')}`);
    }
  } catch (e) {
    console.log(`✘ ${name.padEnd(12)} 失败: ${(e.cause?.code || e.message || '').slice(0, 40)}`);
  }
}
