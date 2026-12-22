# 自用 TVBox 接口

整合社区热门合集（饭太硬镜像 / 摸鱼 / 香雅情 / 俊哥 Top98 等），一键生成通用 TVBox 主配置。

## 订阅地址（按优先级）

```
https://tvbox-config-kyy5t3a4gd5.qoder.zone/tvbox.json        ← 首选（Qoder Sites，国内可达）
https://tvbox-config-kyy5t3a4gd5.qoder.zone/tvbox-lite.json   ← 轻量版（无jar站，弱盒子防卡死）
https://gh-proxy.com/https://raw.githubusercontent.com/fniks/tvbox-config/main/dist/tvbox.json
https://cdn.jsdelivr.net/gh/fniks/tvbox-config@main/dist/tvbox.json   ← 缓存约12h，purge.jsdelivr.net 可强刷
```

- 用户要求：**不要使用局域网 URL 导入**（`scripts/serve.mjs` 仅留作应急，平时不启动）

## 产物结构

- `dist/tvbox.json` — 主接口：123 站点（官源/影视/动漫/短剧/采集/磁力·网盘/直播/搜索/工具 分类排序）、14 直播线路、20 解析、全局 jar（饭太硬 fan，~1.4MB）
- `site/` — Qoder Sites 发布目录（`tvbox.json` + 状态页 `index.html`），**build 后必须 `cp dist/tvbox.json site/tvbox.json` 再发布**
- `upstreams.json` — 上游清单（抓取源 / 直播源 / manualSubs 手动订阅）
- `cache/` — 上游快照 + `dead_blacklist.json` 死源黑名单（持久累积，防止死源复活）

## 脚本一览

| 命令 | 作用 |
|---|---|
| `node scripts/build.mjs` | 合并上游生成 dist/tvbox.json；抓取失败自动回退 cache，不会出残缺配置 |
| `node scripts/selfhost.mjs` | **build 后必须跑**：按上游 `owner/repo/ref/path` 目录结构镜像下载到 site/（**不能打平改名**，见"坑"），jar/js/ext 全部改 qoder.zone 直链，并递归补抓 js 规则里的相对 import 依赖 |
| `node scripts/fongmi.mjs` | **selfhost 后必须跑（FongMi 版）**：全局 spider 换为明文 jar_pg_spider.jar，剔除仅存在于饭太硬 guard 壳 jar 的 csp 站（见"坑"）|
| `node scripts/test_sites.mjs` | 全量体检 287 站：采集站请求 ac=list、js 站校验规则、ext 站校验 JSON，产出 cache/site_test.json |
| `node scripts/test_csp.mjs` | csp 站 jar 类名复核：解 zip 抽 classes.dex 扫 `com.github.catvod.spider.*` |
| `node scripts/prune.mjs` | **严格体检**：直播必须解析出频道、接口站必须有内容（连通但空也判死）、py 规则直接剔除；结果合并进黑名单，下次 build 自动生效。连接超时记"暂保留"，网络稳定后重跑 |
| `node scripts/check.mjs` | 上游整体可用性（JSON/m3u/txt 格式探测） |
| `node scripts/verify.mjs` | `--lives/--misc/--sites` 分项验证（频道数、jar、EPG、直连站抽样） |
| `node scripts/jar_scope.mjs` | 各上游 jar 归属与 csp 站点重合度分析 |

## 发布流程（改完配置后）

1. `node scripts/build.mjs && node scripts/selfhost.mjs`（selfhost 已同步写 site/tvbox.json，无需再手动 cp）
2. 重新生成 lite 版：从 dist/tvbox.json 过滤 `!/^csp_/.test(api) && !jar` 的站点写入 site/tvbox-lite.json
3. `git add -A && git commit && git push origin main`（GitHub 被 reset 就重试，不影响主渠道）
4. Qoder Sites：让助手执行 prepare_site（新 actionId，descriptorStatus 从 pending 变 written 后重试同参数）→ publish_site → curl 验证线上 JSON
5. 电视端重新填一次配置地址才会拉新（App 有本地缓存）

## 关键规则与已踩的坑

- **镜像只套 raw.githubusercontent**：`cn()` 对 gh-proxy 前缀先剥再套，防止双前缀 404；**csp_ 开头的类名必须原样保留**——曾误给类名加 `https://` 前缀，导致 165 个 jar 站全灭（症状：只有 js/采集站能用）
- **jar 与 csp 类匹配**：全局 jar 是饭太硬 fan.txt，只覆盖 fty/0821 上游的 csp 类；其余上游的 csp 站写入站点级 `jar` 字段回指各自 jar（新版内核支持，老内核忽略后可能报类不存在）。**上游 jar 域名死亡时（`DEAD_JAR_HOSTS`：摸鱼 .top/.com、home.jundie.top 等）自动剔除该类不在全局 jar 的站点**——摸鱼站（蓝光/无广系列）已因此整体移除，症状是"站点能点开但刷不出内容"
- **ext 字段必须同样绝对化**：XYQ 系规则挂在 `ext`（如 `./XYQHiker/农民影视.json`），不处理会导致 XYQHiker/Bili 站整体刷不出内容；去重按 api+ext+jar 指纹，XYQHiker 靠 ext 区分不误删
- **直播开关**：build.mjs 顶部 `INCLUDE_LIVES = false` 时不输出直播线路并剔除直播类站点（当前按用户要求关闭）
- **py 规则站点一律剔除**：通用客户端无 Python 运行时
- **客户端"Download already in progress" 卡死**：App 首次启动拉默认订阅（raw 域名不通）挂住下载线程，之后填什么地址都秒报"配置获取失败"。解法：强制停止 → 清除数据 → 重开再填
- **电视端 timeout 但手机浏览器正常**：电视网络到该域名不通或老系统 TLS 握手失败，改用局域网 http:// 直连方案
- **Manifest Malformed**：采集线路的播放地址失效，属上游片源问题；换线路/换播放器内核（IJK）/开解析兜底
- 已按个人偏好过滤：**直播/电视/书籍/音频/音乐** 与教育/体育/广播/少儿类站点（`DROP_SITE_NAME`、`DROP_SITE_KEYS_EXACT`，在 build.mjs 顶部；2026-12-22 用户明确要求直播/书籍/音乐一律不要）。注意过滤发生在分类加前缀之前，通用名站点（如 key `lf_js_lf_live`）要用 key 精确剔除
- 直播源里 `type:0` 兼容 m3u 和 txt；EPG 统一 `epg.112114.xyz`
- 饭太硬 jar 是壳加密（ftyguard so），静态审计不可行，csp 覆盖只能运行时验证（见 `jar_audit.mjs` 注释）
- **fan guard jar 与 FongMi 5.x 互斥**：`jar_fan.txt` 实为 ftyguard 壳（38KB dex + 加密 ftyshinidie.guard + 原生 .so），FongMi 无 ftyguard 运行时，导入即"几乎全部点播入口爬虫加载失败"。解法即 `fongmi.mjs`：全局 spider 用明文 `jar_pg_spider.jar`（影视/OK 原生爬虫集），XYQ 站保留明文 `jar_XYQ.jar` 站点级引用，guard-only 类（csp_XxxGuard 系）站点剔除。换内核后必须清除 App 数据再导入，旧 jar 缓存已设只读会导致仍加载失败
- **js 规则站报"爬虫加载失败"多半是 import 404，不是 jar 问题**：qist js 合集里 123 个规则全部 `import '../lib/rulekit.js'` 相对导入，且 lib 依赖不出现在配置 JSON 里。v1 selfhost 把路径打平改名（`js_xxx.js`）后相对导入解析成 `/lib/rulekit.js` 直接 404，FongMi 初始化 js 爬虫即抛 SpiderLoadException，**全/ lite 配置一起报错**。v2 起 site/ 按上游目录结构镜像（`qist/tvbox/master/js/x.js` + `qist/tvbox/master/lib/*.js`），相对 import 与 ext 里 `$$$./lib/x.js` 自然命中；改脚本后验证方式：site/tvbox.json 中每个本站 .js 的全部相对 import 目标在 site/ 下必须存在（见 selfhost 尾部统计）

## 日常维护节奏

- 每 1–2 周或发现源失效时：`prune.mjs`（网络好时跑）→ `build.mjs` → 发布
- 增删上游：编辑 `upstreams.json` 的 `jsonSources`（保留 cache 文件名做兜底）
- 想永久屏蔽某站：把 key 加进 build.mjs 的 `DROP_SITE_KEYS_EXACT`
- 上游全是社区公益维护，换域名/失效属正常，以脚本结果为准

## 注意

- 局域网服务是临时进程（node 单文件 http server，2 小时自动回收），重启方法见本文"发布流程"或让助手执行
- 配置仅供个人学习使用，请遵守内容版权相关规定
