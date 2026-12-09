# 04 技术架构

> 状态：v1.0 草案。相关决策见 [09-decisions.md](09-decisions.md)。

## 1. 总体

```
┌──────────────── 患者安卓手机（Chrome / Edge，已安装到桌面） ────────────────┐
│                                                                              │
│   界面层 ui/*        ── 只负责渲染与交互，调用下面两层                        │
│        │                                                                     │
│   核心层 core/*      ── 纯函数：校验、预警、统计、日期、图表几何、加密、迁移  │
│        │                （不依赖 DOM / IndexedDB，Node 中可直接测试）         │
│   存储层 store/*     ── IndexedDB 读写、事务、持久存储申请                    │
│        │                                                                     │
│   IndexedDB "tavr-monitor"      Service Worker 缓存（只缓存应用文件）         │
└──────────────────────────────────────────────────────────────────────────────┘
                 ▲ 仅在首次安装 / 更新时下载应用文件（无任何数据上行）
                 │
      Cloudflare Pages  https://hcsx.pages.dev/tavr/   ← GitHub wxuanm/hcsx main 分支自动部署
```

- **无服务端逻辑、无 API、无数据库**。Pages 只提供静态文件。
- **无构建**：仓库里的文件就是线上文件，浏览器直接加载原生 ES Modules。
- **运行时零第三方依赖**：图表用自写 SVG 模块，加密用浏览器 Web Crypto。

## 2. 仓库目录

```
hcsx/                               ← 仓库根 = Pages 输出目录
├── index.html                      ← 站点根页（链接到 /tavr/）
├── _headers                        ← Cloudflare Pages 响应头（CSP、缓存策略）
├── README.md
├── CLAUDE.md                       ← AI 协作说明（工作流、约定）
├── package.json                    ← 仅开发依赖与测试脚本（不部署运行）
├── docs/                           ← 规格文档（本目录）
├── tests/
│   ├── unit/                       ← core/* 单元测试（node:test）
│   ├── store/                      ← store/* 测试（fake-indexeddb）
│   ├── e2e/                        ← 端到端测试（Playwright）
│   └── fixtures/                   ← 样例记录、旧版本数据、备份文件
└── tavr/                           ← 应用（scope = /tavr/）
    ├── index.html                  ← 单页外壳
    ├── manifest.webmanifest
    ├── sw.js                       ← Service Worker
    ├── version.js                  ← 应用版本号（唯一来源）
    ├── css/
    │   ├── base.css                ← 设计令牌、适老化字号档、通用组件
    │   └── print.css               ← 就诊汇总打印样式
    ├── icons/                      ← 192/512 PNG、maskable 图标
    └── js/
        ├── app.js                  ← 启动：打开 DB、迁移、注册 SW、路由
        ├── router.js               ← hash 路由 #/entry #/trend #/records #/report #/settings
        ├── core/
        │   ├── model.js            ← 记录/设置校验、默认值、迁移
        │   ├── alerts.js           ← 预警规则引擎（02 文档）
        │   ├── status.js           ← 首页状态（AR-STAT）
        │   ├── stats.js            ← 统计
        │   ├── dates.js            ← 时段判定、本地日期、术后天数
        │   ├── chart.js            ← 折线图几何计算 → SVG 字符串
        │   ├── backup.js           ← 加密/解密、备份打包与解析、合并策略
        │   ├── csv.js              ← CSV 导出（P1）
        │   ├── env.js              ← 运行环境检测（微信、安装模式），输入为 UA/媒体查询结果
        │   └── settings-summary.js ← 设置页折叠卡片的摘要文案与默认展开规则
        ├── store/
        │   ├── db.js               ← 打开、升级、事务封装
        │   ├── records.js          ← 记录增删改查
        │   ├── settings.js         ← 设置读写
        │   └── meta.js             ← 元数据读写
        └── ui/
            ├── dom.js              ← 极简 DOM 工具（h()、转义）
            ├── entry.js            ← 录入页
            ├── alert-view.js       ← 结果卡、紧急全屏提示
            ├── trend.js
            ├── records.js
            ├── report.js
            ├── settings.js
            └── banners.js          ← 备份提醒、安装引导、微信提示、更新提示
```

## 3. 模块边界与依赖规则

| 层 | 可以依赖 | 禁止 |
|---|---|---|
| `core/*` | 仅 `core/*` | DOM、`window`、`indexedDB`、`navigator`（加密模块使用的 `crypto.subtle` 除外，Node 22 与浏览器均提供） |
| `store/*` | `core/*`、`indexedDB` | DOM |
| `ui/*` | `core/*`、`store/*`、DOM | 直接写 IndexedDB |

- **时间注入**：所有涉及"现在"的 core 函数接收 `now` 参数，不在内部调用 `Date.now()`，便于测试。
- **时区**：本地日期计算统一由 `dates.js` 提供（`localDateKey(isoString) → "YYYY-MM-DD"`），测试在固定时区 `TZ=Asia/Shanghai` 下运行，另有一组用例在 `TZ=UTC` 下验证跨日边界。
- **XSS 防护**：界面所有用户文本（备注、药名、症状描述）通过 `textContent` 或 `dom.js` 的转义函数输出，禁止拼接 `innerHTML`。图表 SVG 字符串由 `chart.js` 生成，只包含数值与固定标签。

## 4. 数据流

### 4.1 保存一条记录

```
录入页 → model.normalize(input)           // 全角转换、四舍五入、空值处理
       → model.validate(record, now)       // 失败：逐字段显示错误，停止
       → records.listAll()                 // 历史（用于趋势规则）
       → alerts.evaluate(record, history, thresholds)
       → records.put(record + alerts + thresholdsSnapshot)   // 事务提交后才算成功
       → meta.set('recordsChangedSinceBackup', true)
       → alert-view：有 urgent → 全屏提示；否则显示结果卡
```

数据量估算：每天 2–3 条，10 年约 1 万条，每条 < 2 KB，总量 < 20 MB。全量读取历史在可接受范围；趋势规则只用最近 8 天数据，可按 `measuredAt` 索引范围查询优化。

### 4.2 启动

```
app.js → 打开 IndexedDB（升级结构） → 读取设置（不存在则写默认值） → 数据迁移
       → navigator.storage.persist() → 注册 sw.js → 环境检测与横幅 → 路由到 #/entry
```

## 5. PWA 与离线

| 项 | 设计 |
|---|---|
| Manifest | `name`: "TAVR 术后监测"，`short_name`: "术后监测"，`start_url`: `/tavr/`，`scope`: `/tavr/`，`display`: `standalone`，`theme_color`/`background_color` 浅色，图标 192/512 + maskable |
| Service Worker 作用域 | `/tavr/`（`sw.js` 位于 `/tavr/` 下，无需额外头） |
| 缓存策略 | 预缓存（precache）全部应用文件，**缓存优先**；缓存名含版本号 `tavr-v<version>` |
| 文件清单 | `sw.js` 内的 `PRECACHE` 数组手工维护；**测试 T-PWA-01 会扫描 `tavr/` 目录，断言每个应用文件都在清单内**，防止遗漏导致离线白屏 |
| 更新 | 新 SW 安装后进入 waiting，不自动 `skipWaiting`；页面检测到 waiting 时显示"有更新，点击刷新"，点击后发送消息让其 `skipWaiting` 并刷新（FR-PWA-05） |
| 旧缓存 | 新 SW 激活时删除名称不同的旧缓存 |
| 数据 | SW 不接触 IndexedDB，不拦截任何非本站请求 |

## 6. 部署与发布

| 项 | 设计 |
|---|---|
| 托管 | Cloudflare Pages 项目 `hcsx`，连接 GitHub `wxuanm/hcsx`，生产分支 `main`，无构建命令，输出目录 `/` |
| 预览 | 非 `main` 分支自动生成预览地址（`<分支>.hcsx.pages.dev`），用于真机验收后再合并 |
| 响应头 `_headers` | 见下表 |
| 不部署的文件 | `docs/`、`tests/`、`package.json` 等也会被上传到 Pages（无构建步骤），但不含任何患者数据，且不被应用引用。如需排除，后续可改为输出目录 `tavr` 的上一级构建脚本——第一版接受此情况（见 ADR-007） |

**`_headers`**

```
/tavr/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()

/tavr/sw.js
  Cache-Control: no-cache

/tavr/version.js
  Cache-Control: no-cache
```

`connect-src 'self'` 保证即使代码出错也无法把数据发到外部域名（NFR-01）。

### 版本发布流程

1. 修改 `tavr/version.js` 的版本号（语义化版本）。
2. 版本号同时用于 SW 缓存名。为保持 `sw.js` 为经典脚本、兼容性最好，`sw.js` 内另写一份版本常量；**测试 T-PWA-02 断言两处版本号一致**。修改 `sw.js` 的内容（哪怕只改版本号）会让浏览器识别到新版本 SW。
3. 测试全绿 → 推送功能分支 → 预览地址真机验收 → 合并到 `main` → 自动上线。
4. 打标签 `v<version>`。

## 7. 开发与测试工具

| 用途 | 工具 | 说明 |
|---|---|---|
| 单元测试 | Node 22 内置 `node:test` + `node:assert` | 零依赖；`node --test --experimental-test-coverage` 出覆盖率 |
| IndexedDB 测试 | `fake-indexeddb`（devDependency） | 在 Node 中模拟 IndexedDB |
| 端到端测试 | `@playwright/test`（devDependency） | 使用本机已安装的 Edge（`channel: 'msedge'`），不额外下载浏览器；模拟 Android 视口 |
| 本地预览 | `npx http-server . -p 8080 -c-1`（或任意静态服务器） | 访问 `http://localhost:8080/tavr/`；localhost 下 SW 可用 |
| 代码风格 | 不引入 lint 工具（第一版）；约定见 CLAUDE.md | |

时区设置：Windows 下 npm 脚本不支持 `TZ=… 命令` 前缀，因此由测试入口 `tests/run.mjs` 在启动子进程时设置 `TZ` 环境变量（Node 在 Windows 上同样读取 `TZ`），不引入 `cross-env`。

`package.json` 脚本：

| 命令 | 作用 |
|---|---|
| `npm test` | 运行 unit + store 测试（`TZ=Asia/Shanghai`） |
| `npm run test:utc` | 在 `TZ=UTC` 下运行日期相关测试 |
| `npm run test:coverage` | 覆盖率报告，core 行覆盖率须 ≥ 90% |
| `npm run test:e2e` | Playwright 端到端测试 |
| `npm run serve` | 本地静态服务器 |
