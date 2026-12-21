# 自用 TVBox 接口

整合社区热门合集（饭太硬镜像 / 摸鱼 / 香雅情 / 俊哥 Top98 等），一键生成通用 TVBox 主配置。

## 产物

- `dist/tvbox.json` — 主接口文件：约 200 个点播站点（按 官源/影视/动漫/短剧/采集/磁力·网盘/直播/搜索/工具 分类排序）、14 条直播线路（综合频道在前、轮播居中，央视/卫视/ipv6 等）、20 个解析、全局 jar（饭太硬系，1.4MB）。已按个人偏好剔除 教育/体育/广播/音乐 类源
- `upstreams.json` — 上游清单（脚本抓取源 + 直播源 + 手动订阅源）
- `scripts/build.mjs` — 合并脚本；`scripts/check.mjs` — 上游可用性体检

## 导入 TVBox

方式一（推荐，本机文件）：TVBox 设置 → 配置地址填

```
file:///storage/emulated/0/tvbox/tvbox.json
```

先把 `dist/tvbox.json` 复制到盒子 `tvbox` 目录（手机版直接选本地文件）。

方式二（局域网共享）：在本机执行

```bash
cd dist && npx http-server -p 8182
```

盒子与电脑同一 Wi-Fi 时填 `http://<电脑IP>:8182/tvbox.json`。

方式三（长期自用）：把 `dist/tvbox.json` 推到 GitHub 仓库，填 raw 地址（国内网络建议套 `https://gh-proxy.com/` 前缀）。

## 订阅地址（按国内可达性排序）

电视端直接填以下任一条：

```
https://cdn.jsdelivr.net/gh/fniks/tvbox-config@main/dist/tvbox.json
https://gcore.jsdelivr.net/gh/fniks/tvbox-config@main/dist/tvbox.json
https://gh-proxy.com/https://raw.githubusercontent.com/fniks/tvbox-config/main/dist/tvbox.json
```

- jsDelivr 对 `@main` 分支约缓存 12 小时，加查询参数无效。推送更新后如需立即生效：访问 `https://purge.jsdelivr.net/gh/fniks/tvbox-config@main/dist/tvbox.json` 清缓存，或临时改用固定版本地址 `https://cdn.jsdelivr.net/gh/fniks/tvbox-config@<commit短哈希>/dist/tvbox.json`。
- 原 `raw.githubusercontent.com` 直连与 `ghproxy.net` 在部分网络环境不可达，故不再作首选。

## 日常更新 / 维护

```bash
node scripts/check.mjs    # 体检上游是否还活着
node scripts/build.mjs    # 重新合并生成 dist/tvbox.json
```

- 抓取失败会自动回退到 `cache/` 下最近一次的成功副本，不会生成残缺配置。
- 想增删上游：编辑 `upstreams.json`；`jsonSources` 里换 `url` 即可，抓取失败时保留 `cache` 文件兜底。
- 直播线路里 `type:0` 支持 m3u 和 TVBox txt 两种格式，EPG 统一走 `epg.112114.xyz`。
- 部分社区源（饭太硬、肥猫、OK）是 JS 跳转页，脚本抓不了，但可直接填入支持多仓/跳转的客户端，见 `upstreams.json` 的 `manualSubs`。

## 注意

- 上游全部为社区公益维护，随时可能换域名或失效，属正常现象，以 `check.mjs` 结果为准。
- 公开直播源晚高峰易卡顿，优先用 `范明明·ipv6` / `iptv-org` 线路；家庭宽带支持 ipv6 时体验明显更好。
- 配置仅供个人学习使用，请遵守内容版权相关规定。
