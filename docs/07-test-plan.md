# 07 测试计划

> 状态：v1.0 草案。TDD：每个用例先写测试并确认失败，再实现。用例编号 `T-*` 在测试名称中出现，便于追溯，例如 `test('T-ALERT-03 心率 39 触发 AR-HR-01', ...)`。

## 1. 测试分层

| 层 | 范围 | 工具 | 运行方式 | 目标 |
|---|---|---|---|---|
| L1 单元 | `core/*` 纯函数 | `node:test` | `npm test` | core 行覆盖率 ≥ 90%，规则 100% 覆盖 |
| L2 存储 | `store/*` | `node:test` + `fake-indexeddb` | `npm test` | 增删改查、事务、升级、迁移 |
| L3 静态检查 | 源码与配置 | `node:test`（读文件扫描） | `npm test` | 隐私、PWA 清单、版本一致 |
| L4 端到端 | 页面流程 | Playwright + 本机 Edge，Pixel 7 视口 | `npm run test:e2e` | 关键用户流程 |
| L5 真机验收 | 患者手机 | 人工，按 §4 清单 | 每阶段结束 | 实际可用性 |

**测试约定**

- 时间全部注入（`now` 参数），禁止测试依赖当前真实时间。
- 默认在 `TZ=Asia/Shanghai` 运行；`T-DATE-*` 另在 `TZ=UTC` 运行一次。
- 测试数据全部虚构，放在 `tests/fixtures/`。
- 一个测试只验证一件事；边界值必须两侧都测。

## 2. 用例清单

### 2.1 日期与时段（`core/dates.js`）——T-DATE

| 编号 | 用例 | 对应 |
|---|---|---|
| T-DATE-01 | 04:00 → morning；11:59 → morning；12:00 → noon；17:59 → noon；18:00 → evening；03:59 → evening | FR-ENTRY-03 |
| T-DATE-02 | `localDateKey` 对 `2026-12-07T23:30:00+08:00` 返回 `2026-12-07`；对 `2026-12-07T16:30:00Z` 在上海时区返回 `2026-12-08` | NFR-09 |
| T-DATE-03 | 术后天数：手术当天 0；次日 1；跨月、跨年正确；未设置手术日期返回 null | 03 §7 |
| T-DATE-04 | 年龄：出生年份 1948、当前 2026 → 78；未设置返回 null | 03 §7 |
| T-DATE-05 | 日期差按本地自然日计算，不受具体时刻影响（23:59 与次日 00:01 相差 1 天） | AR-WT、AR-BP-04 |

### 2.2 模型校验与规范化（`core/model.js`）——T-MODEL

| 编号 | 用例 | 对应 |
|---|---|---|
| T-MODEL-01 | 全部指标为空且无症状 → 校验失败 | FR-ENTRY-01 |
| T-MODEL-02 | 只填一项（如仅体温）→ 通过；只勾一个症状 → 通过 | FR-ENTRY-01 |
| T-MODEL-03 | 各字段合理范围边界：最小值、最大值通过；最小值−1/最大值+1（小数字段 ±0.1）失败 | FR-ENTRY-07 |
| T-MODEL-04 | 血压 `sys ≤ dia` 失败 | 03 §2.2 |
| T-MODEL-05 | `measuredAt` 晚于 now 5 分钟内通过，超过 5 分钟失败 | FR-ENTRY-02 |
| T-MODEL-06 | 全角数字与全角小数点规范化（`３６．５` → 36.5） | 03 §2.2 |
| T-MODEL-07 | 小数超过 1 位四舍五入（61.45 → 61.5，36.04 → 36.0）；整数字段输入小数失败 | 03 §2.2 |
| T-MODEL-08 | 未知症状代码、重复症状 → 失败 | 03 §2.2 |
| T-MODEL-09 | 备注超过 500 字、其他症状描述超过 100 字 → 失败 | FR-ENTRY-06 |
| T-MODEL-10 | `defaultSettings()` 包含 02 §5 全部阈值键且值正确 | 03 §3 |
| T-MODEL-11 | 读取缺少部分阈值键的设置 → 用默认值补齐，其余保持不变 | 03 §3 |
| T-MODEL-12 | 阈值一致性校验：每条约束违反时失败并指出字段；全部满足时通过 | 02 §5 |
| T-MODEL-13 | 阈值超出可调范围 → 失败 | 02 §5 |
| T-MODEL-14 | `migrate` 对当前版本数据原样返回；对高于当前版本的数据抛出"请先更新应用" | 03 §6 |

### 2.3 预警规则（`core/alerts.js`）——T-ALERT

每条规则至少覆盖：刚好触发、刚好不触发、字段为空不触发。

| 编号 | 用例 | 对应 |
|---|---|---|
| T-ALERT-01 | hr 39 → AR-HR-01 urgent；hr 40 → 不触发 AR-HR-01 | AR-HR-01 |
| T-ALERT-02 | hr 49 → AR-HR-02；hr 50 → 无心率预警 | AR-HR-02 |
| T-ALERT-03 | hr 38 → 只输出 AR-HR-01（同方向抑制 AR-HR-02） | §2 抑制规则 |
| T-ALERT-04 | hr 101 → AR-HR-04；hr 100 → 无；hr 121 → 只有 AR-HR-03 | AR-HR-03/04 |
| T-ALERT-05 | 自定义阈值 `hr.low = 55`：hr 54 触发，hr 55 不触发 | FR-ALERT-05 |
| T-ALERT-06 | sys 180 → AR-BP-01；179/80 → AR-BP-03；dia 110 → AR-BP-01；dia 109（sys 正常）→ AR-BP-03 | AR-BP-01/03 |
| T-ALERT-07 | sys 89 → AR-BP-02；sys 90 → 无 | AR-BP-02 |
| T-ALERT-08 | 只填舒张压 95 → AR-BP-03；只填收缩压时按收缩压判定 | 3.2 说明 |
| T-ALERT-09 | 连续 3 天每天有偏高血压 → AR-BP-04，且抑制 AR-BP-03；只有 2 天 → 无 AR-BP-04 | AR-BP-04 |
| T-ALERT-10 | 3 天中间一天无血压记录 → 连续中断，不触发 AR-BP-04；中间一天有记录但正常 → 中断 | AR-BP-04 |
| T-ALERT-11 | 同一天多条，只要一条偏高即算该天偏高 | AR-BP-04 |
| T-ALERT-12 | 体重：3 天内基准最低 60.0，本次 61.5 → AR-WT-01；61.4 → 无 | AR-WT-01 |
| T-ALERT-13 | 体重：7 天窗口最低 60.0，本次 62.5，3 天窗口最低 61.5 → 只有 AR-WT-02 | AR-WT-02 |
| T-ALERT-14 | 同时满足 AR-WT-01 与 AR-WT-02 → 只输出 AR-WT-01 | 3.3 说明 |
| T-ALERT-15 | 窗口边界：D−3 日的记录计入，D−4 日的不计入；同一天但测量时间晚于本次的记录不计入 | 3.3 基准集合 |
| T-ALERT-16 | 无历史体重 → 不评估体重规则 | 3.3 |
| T-ALERT-17 | 浮点：60.1 → 61.6（增幅 1.5000000000000002 或 1.4999…）按 1.5 处理，触发 | 3.3 说明 |
| T-ALERT-18 | 3 天内下降 2.0 → AR-WT-03；下降 1.9 → 无 | AR-WT-03 |
| T-ALERT-19 | 体温 39.0 → AR-TEMP-01；38.9 → AR-TEMP-02；38.0 → AR-TEMP-02；37.9 → AR-TEMP-03；37.3 → AR-TEMP-03；37.2 → 无；35.4 → AR-TEMP-04；35.5 → 无 | AR-TEMP-* |
| T-ALERT-20 | 每个症状代码对应正确规则与级别；`other` 不产生预警 | AR-SYM-* |
| T-ALERT-21 | 多个预警排序：urgent > contact > notice，同级按规则编号 | §1 |
| T-ALERT-22 | 文案中的占位符全部被替换（不出现 `{`），数值格式正确（体重 1 位小数） | §3 |
| T-ALERT-23 | 所有文案不含诊断性词语（列表："诊断为""确诊""你患有"）且包含"建议" | FR-ALERT-06 |
| T-ALERT-24 | 编辑记录场景：`history` 中不含本记录自身（由调用方保证，测试 `evaluate` 不因自身重复而误判） | FR-RECORD-03 |
| T-ALERT-25 | 返回的每条 Alert 字段完整（ruleId/level/metric/message/value/threshold） | §2 |

### 2.4 首页状态（`core/status.js`）——T-STAT

| 编号 | 用例 | 对应 |
|---|---|---|
| T-STAT-01 | 今天有早上记录、无晚上记录 → `{morning: true, noon: false, evening: false}` | FR-ALERT-07 |
| T-STAT-02 | 最近记录 47 小时前 → 无 AR-STAT-01；48 小时前 → 触发，天数为 2 | AR-STAT-01 |
| T-STAT-03 | 无任何记录 → 不触发 AR-STAT-01 | AR-STAT-01 |
| T-STAT-04 | 23 小时前有 contact 预警 → AR-STAT-02；25 小时前 → 无；只有 notice → 无 | AR-STAT-02 |
| T-STAT-05 | 备份提醒：有新记录且距上次备份 ≥ 7 天 → 显示；当天已"稍后提醒" → 不显示；从未备份且有记录满 7 天 → 显示 | FR-BACKUP-04 |

### 2.5 统计（`core/stats.js`）——T-STATS

| 编号 | 用例 | 对应 |
|---|---|---|
| T-STATS-01 | 次数、平均（1 位小数）、最高及日期、最低及日期 | FR-REPORT-03 |
| T-STATS-02 | 某指标无数据 → 次数 0，其他为 null | FR-REPORT-03 |
| T-STATS-03 | 超阈值次数按**记录保存时**的预警计算（使用 `alerts`，而非当前阈值） | FR-ALERT-04 |
| T-STATS-04 | 按时间范围过滤：起止日期包含边界（本地日期） | FR-REPORT-01 |
| T-STATS-05 | 默认范围：有上次复诊日 → 从复诊日到今天；无 → 最近 30 天 | FR-REPORT-01 |
| T-STATS-06 | 异常事件列表：按时间倒序，包含预警与症状，`other` 症状显示其描述 | FR-REPORT-05 |
| T-STATS-07 | 1 万条记录统计耗时 < 200ms | NFR-04 |

### 2.6 图表几何（`core/chart.js`）——T-CHART

| 编号 | 用例 | 对应 |
|---|---|---|
| T-CHART-01 | Y 轴范围 = 数据与正常范围并集，上下各留 10% | 05 §4 |
| T-CHART-02 | 点的 x 坐标按实际时间线性映射；同一天两条记录 x 不同 | 05 §4 |
| T-CHART-03 | 超阈值点带"异常"标记 | FR-TREND-02 |
| T-CHART-04 | 空数据 → 返回空状态标记，不抛错；单点数据 → 正常绘制 | 05 §4 |
| T-CHART-05 | 输出 SVG 字符串不包含任何用户文本（只含数字与固定标签） | SEC-05 |
| T-CHART-06 | X 轴刻度：7 天按日、30 天按周、全部按月 | 05 §4 |

### 2.7 备份（`core/backup.js`）——T-BACKUP

| 编号 | 用例 | 对应 |
|---|---|---|
| T-BACKUP-01 | 加密后解密得到相同数据（往返） | FR-BACKUP-01/02 |
| T-BACKUP-02 | 两次加密同一数据，salt、iv、密文均不同 | SEC-06 |
| T-BACKUP-03 | 外层 JSON 字段与 03 §5.1 一致，不含任何患者字段（扫描明文中不出现姓名、"sys" 等） | 03 §5.1 |
| T-BACKUP-04 | 迭代次数为 600000，算法参数正确 | SEC-06 |
| T-BACKUP-05 | 错误密码 → 抛出统一错误"密码错误或文件已损坏"；篡改密文 1 字节 → 同一错误 | SEC-07 |
| T-BACKUP-06 | 非备份文件（任意 JSON、非 JSON、`format` 不对）→ "不是有效的备份文件" | FR-BACKUP-02 |
| T-BACKUP-07 | 备份内层 `schemaVersion` 高于当前 → "请先更新应用" | 03 §6 |
| T-BACKUP-08 | 内层某条记录校验失败 → 整体拒绝并报告序号 | 03 §5.2 |
| T-BACKUP-09 | 预览信息：记录数、最早与最晚日期 | FR-BACKUP-03 |
| T-BACKUP-10 | 合并：ID 不同全部保留；ID 相同保留 `updatedAt` 较新的；返回新增/更新/跳过计数 | FR-BACKUP-03 |
| T-BACKUP-11 | 覆盖：结果等于备份内容 | FR-BACKUP-03 |
| T-BACKUP-12 | 密码少于 6 位、两次不一致 → 校验失败 | FR-BACKUP-01 |
| T-BACKUP-13 | 文件名格式 `tavr-backup-YYYYMMDD-HHmm.tavrbak` 且不含姓名 | 03 §5.3 |

### 2.8 环境检测（`core/env.js`）——T-ENV

| 编号 | 用例 | 对应 |
|---|---|---|
| T-ENV-01 | 微信 UA → `wechat: true`；Chrome / Edge 安卓 UA → false | FR-PWA-04 |
| T-ENV-02 | standalone 媒体查询结果为 true → `installed: true` | FR-PWA-04 |
| T-ENV-03 | 横幅优先级：微信 > 更新 > 备份 > 安装；同时满足时只返回最高的 | 05 §8 |
| T-ENV-04 | 安装引导 7 天内关闭过 → 不显示；第 7 天起显示 | 05 §8 |

### 2.9 存储（`store/*`）——T-STORE

| 编号 | 用例 | 对应 |
|---|---|---|
| T-STORE-01 | 首次打开创建 3 个对象仓库与 `measuredAt` 索引 | 03 §1 |
| T-STORE-02 | 首次读取设置返回默认设置并写入 | 03 §3 |
| T-STORE-03 | 记录 put / get / delete / listAll（按时间排序）/ listRange | 03 §1 |
| T-STORE-04 | 编辑记录更新 `updatedAt`，`createdAt` 不变 | FR-RECORD-03 |
| T-STORE-05 | 覆盖导入在一个事务中完成：中途失败时原数据不变 | NFR-06 |
| T-STORE-06 | 清除全部数据后记录为空、设置恢复默认 | FR-SET-06 |
| T-STORE-07 | 记录增删改后 `recordsChangedSinceBackup = true`；导出备份后为 false 且 `lastBackupAt` 更新 | 03 §4 |

### 2.10 静态检查——T-PRIV / T-PWA

| 编号 | 用例 | 对应 |
|---|---|---|
| T-PRIV-01 | 扫描 `tavr/` 全部源码：无 `http://` / `https://` 外部 URL（允许注释中的说明链接白名单为空）；除 `sw.js` 外不出现 `fetch(`、`XMLHttpRequest`、`sendBeacon`、`WebSocket`、`EventSource` | NFR-01、SEC-02/03 |
| T-PRIV-02 | `_headers` 中 `/tavr/*` 的 CSP 包含 `default-src 'self'` 与 `connect-src 'self'`，不含 `unsafe-inline` / `unsafe-eval` | SEC-01 |
| T-PRIV-03 | `tavr/` 下 HTML 无内联 `<script>` 代码与 `on*=` 事件属性（CSP 兼容） | SEC-01 |
| T-PWA-01 | `tavr/` 下每个应用文件（html/js/css/webmanifest/图标）都在 `sw.js` 的 `PRECACHE` 列表中；列表中的每个文件都存在 | FR-PWA-02 |
| T-PWA-02 | `version.js` 与 `sw.js` 中的版本号一致 | 04 §6 |
| T-PWA-03 | `sw.js` 的 fetch 处理只响应同源且路径以 `/tavr/` 开头的 GET 请求 | SEC-10 |
| T-PWA-04 | manifest：`start_url` 与 `scope` 为 `/tavr/`，`display: standalone`，含 192 与 512 图标 | FR-PWA-01 |
| T-UI-XSS-01 | `tavr/js/ui/` 源码中不出现 `innerHTML`、`outerHTML`、`insertAdjacentHTML`、`document.write`（图表 SVG 通过 DOMParser 解析 `chart.js` 输出的白名单除外，需在代码中注明） | SEC-05 |

### 2.11 端到端（Playwright，Pixel 7 视口）——T-E2E

| 编号 | 流程 | 对应 |
|---|---|---|
| T-E2E-01 | 打开首页 → 录入四项正常值 → 保存 → 看到"各项正常" → 记录页出现该条 | FR-ENTRY、FR-RECORD-01 |
| T-E2E-02 | 录入心率 38 → 出现全屏紧急提示，含 `tel:120` 链接 → 点"我知道了"关闭 | FR-ALERT-02 |
| T-E2E-03 | 录入收缩压 300 → 显示"请检查数值"，未保存 | FR-ENTRY-07 |
| T-E2E-04 | 编辑记录把心率改为 45 → 记录页出现联系医生标记 | FR-RECORD-03 |
| T-E2E-05 | 删除记录需页面内二次确认 | FR-RECORD-04 |
| T-E2E-06 | 导出备份 → 清除全部数据 → 导入备份（覆盖）→ 记录恢复 | FR-BACKUP |
| T-E2E-07 | 导入时输错密码 → 提示错误，现有数据不变 | FR-BACKUP-02 |
| T-E2E-08 | 加载完成后切换为离线 → 刷新页面仍可打开并录入 | FR-PWA-02 |
| T-E2E-09 | 汇总页打印媒体模拟：导航、按钮隐藏；统计表与 4 张缩略图存在 | FR-REPORT-07 |
| T-E2E-10 | 全程拦截网络请求：除同源 `/tavr/` 资源外无任何请求 | NFR-01 |
| T-E2E-11 | 字号切到"特大"后，录入页无横向滚动 | NFR-03 |
| T-E2E-12 | 阈值设置违反一致性约束时无法保存并提示 | FR-SET-03 |

## 3. 需求覆盖矩阵（摘要）

| 需求模块 | 单元/存储/静态 | 端到端 | 真机 |
|---|---|---|---|
| ENTRY | T-DATE、T-MODEL | T-E2E-01/03 | ✓ |
| ALERT | T-ALERT、T-STAT | T-E2E-02/04 | ✓ |
| TREND | T-CHART | — | ✓ |
| RECORD | T-STORE-03/04 | T-E2E-01/04/05 | ✓ |
| REPORT | T-STATS | T-E2E-09 | ✓（打印 PDF） |
| SETTINGS | T-MODEL-10~13、T-STORE-06 | T-E2E-12 | ✓ |
| BACKUP | T-BACKUP、T-STORE-05/07 | T-E2E-06/07 | ✓（真机下载/选择文件） |
| PWA | T-ENV、T-PWA | T-E2E-08 | ✓（安装、离线、更新） |
| 隐私 | T-PRIV、T-UI-XSS-01 | T-E2E-10 | — |

## 4. 真机验收清单（患者安卓手机）

每个阶段结束、合并到 `main` 前，在预览地址上执行与该阶段相关的项：

| 编号 | 检查项 |
|---|---|
| UAT-01 | Chrome/Edge 打开预览地址，"安装应用"后桌面出现图标，点开为独立窗口 |
| UAT-02 | 开启飞行模式，从桌面图标打开，能录入并保存 |
| UAT-03 | 患者本人独立完成一次完整录入，计时 ≤ 30 秒（练习 2–3 次后） |
| UAT-04 | 患者能看清所有文字（"大"档），按钮能准确点中 |
| UAT-05 | 紧急提示的"拨打 120"能调起拨号界面（只调起，不拨出） |
| UAT-06 | 导出备份后在手机"文件/下载"中能找到；能通过微信发给自己；能导入恢复 |
| UAT-07 | 设置页显示"存储已持久化 ✓" |
| UAT-08 | 汇总页"打印 → 另存为 PDF"生成的 PDF 为 1–2 页 A4，内容完整清晰 |
| UAT-09 | 发布新版本后，打开应用出现"有更新"提示，点击后更新成功，数据仍在 |
| UAT-10 | 家庭 Wi-Fi 与移动数据下都能完成首次安装与更新 |
