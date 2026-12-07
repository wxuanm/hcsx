# CLAUDE.md

本仓库是 Cloudflare Pages 静态站点 `https://hcsx.pages.dev/`，当前唯一的应用是 `/tavr/`：TAVR 术后居家监测 PWA。

## 开工前必读

1. `docs/README.md`：文档索引、工作流、编号约定
2. `docs/08-roadmap.md`：当前处于哪个迭代、该迭代的完成标准（DoD）
3. 与本次任务相关的规格（需求 01、规则 02、数据 03、架构 04、界面 05、隐私 06、测试 07）

**规格是唯一依据。** 文档与代码不一致时，以文档为准；需要改行为，先改文档。

## 工作方式：SDD + TDD

1. 确认任务对应的编号（`FR-*`、`AR-*`、`T-*`）；规格不清楚时先问用户或先补文档。
2. 先写测试，测试名以用例编号开头，例如 `test('T-ALERT-03 心率 38 只输出 AR-HR-01', …)`，运行确认失败。
3. 写最少的实现让测试通过，再重构。
4. `npm test` 全绿后才提交；迭代完成时按 08 文档 §4 的 DoD 验收，真机验收通过后打标签 `iter-N`。
5. 提交说明写明涉及的编号。

## 硬性约束

- **隐私**：任何代码不得把数据发往网络；不得引入 CDN、外部字体、统计、错误上报；运行时零第三方依赖（06 文档）。
- **无构建**：原生 ES Modules，仓库文件即线上文件。
- **分层**：`core/*` 为纯函数，不碰 DOM / IndexedDB / `Date.now()`（时间以参数注入）；`ui/*` 不直接操作 IndexedDB（04 文档 §3）。
- **XSS**：用户文本只用 `textContent` 输出，`ui/` 中禁止 `innerHTML` 等（T-UI-XSS-01）。
- **新增应用文件**必须加入 `tavr/sw.js` 的 `PRECACHE`（T-PWA-01 会检查）。
- **改版本号**要同时改 `tavr/version.js` 与 `tavr/sw.js`（T-PWA-02）。
- **医学相关内容**（阈值、提示文案）的修改记录到 `docs/02-alert-rules.md` §7；文案用"建议……"，不写诊断。
- 测试数据全部虚构；`*.tavrbak` 不得提交。

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm test` | 单元 + 存储 + 静态检查（TZ=Asia/Shanghai） |
| `npm run test:utc` | UTC 时区下的日期测试 |
| `npm run test:coverage` | 覆盖率（core ≥ 90%） |
| `npm run test:e2e` | Playwright 端到端（本机 Edge） |
| `npm run serve` | 本地预览 `http://localhost:8080/tavr/` |

## 部署

推送到 `main` 即自动部署到生产；其他分支生成预览地址 `<分支>.hcsx.pages.dev`，真机验收后再合并。

## 约定

- 界面文案、文档、提交说明使用简体中文；代码标识符使用英文。
- 缩进 2 空格，分号结尾，单引号字符串。
