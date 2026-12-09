# 07 测试计划

> 状态：v1.2 草案（设计 review 并经精简，见 09 ADR-011~019）。新增 T-DATE-06、T-MODEL-15~18/21、T-ALERT-29/31/32、T-STATS-08~12、T-CHART-07~08、T-STORE-08、T-BACKUP-14、T-E2E-13~22；修订 T-E2E-01/03/04、T-ALERT-23；撤回项编号保留为"已废弃"。TDD：每个用例先写测试并确认失败，再实现。用例编号 `T-*` 在测试名称中出现，便于追溯，例如 `test('T-ALERT-03 心率 39 触发 AR-HR-01', ...)`。

## 1. 测试分层

| 层 | 范围 | 工具 | 运行方式 | 目标 |
|---|---|---|---|---|
| L1 单元 | `core/*` 纯函数 | `node:test` | `npm test` | core 行覆盖率 ≥ 90%，规则 100% 覆盖 |
| L2 存储 | `store/*` | `node:test` + `fake-indexeddb` | `npm test` | 增删改查、事务、升级、迁移 |
| L3 静态检查 | 源码与配置 | `node:test`（读文件扫描） | `npm test` | 隐私、PWA 清单、版本一致 |
| L4 端到端 | 页面流程 | Playwright + 本机 Edge，Pixel 7 视口 | `npm run test:e2e` | 关键用户流程 |
| L5 真机验收 | 患者手机 | 人工，按 §4 清单 | 每迭代结束 | 实际可用性 |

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
| T-DATE-06 | 报告分组：`2026-12-08 02:30` 归入 12-08 自然日，时段仍为"晚" | 03 §7、FR-REPORT-08 |
| T-DATE-07 | `toInputValue(date)` 输出本地 `YYYY-MM-DDTHH:mm`（供 `datetime-local` 预填），不含秒；跨日 00:05、个位月日补零正确 | FR-ENTRY-02 |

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
| T-MODEL-15 | 仅 `symptoms = ["none"]`（无指标）→ 通过；指标与症状均空 → 失败（"未询问"不能保存为空记录） | FR-ENTRY-01/04 |
| T-MODEL-16 | `none` 与任一其他症状同时存在 → 失败 | FR-ENTRY-04 |
| T-MODEL-17 | 收缩压 300 且 `valueConfirmed = false` → `needsConfirmation` 含 `sys`，不可保存；`valueConfirmed = true` → 可保存，且不影响预警评估 | FR-ENTRY-07 |
| T-MODEL-18 | `strokeOnsetAt` 晚于 `measuredAt` → 失败；未填 → 通过 | FR-ENTRY-12 |
| T-MODEL-19 | 已废弃（测量情境撤回，FR-ENTRY-11） | — |
| T-MODEL-20 | 已废弃（复测关联撤回，FR-ENTRY-13） | — |
| T-MODEL-21 | 编辑且字段有变化 → `lastRevision` 为编辑前版本；再次编辑 → `lastRevision` 被覆盖为上一次编辑前的版本；仅保存无变化 → `lastRevision` 不变 | FR-RECORD-03 |
| T-MODEL-22 | 一键应用起搏器建议：`hr.low` 数值变为 L−5，`source` 保持原值（`default` 仍为 `default`） | FR-ALERT-05 |
| T-MODEL-23 | 设置页摘要（`core/settings-summary.js`）：字号、手术日期与术后天数、用药数、阈值"17 项 · 医嘱 n 项"、记录数与上次备份日期、版本；未填/为空时的文案；患者信息卡仅在未填手术日期时默认展开 | 05 §7 |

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
| T-ALERT-23 | 所有文案不含诊断性词语（列表："诊断为""确诊""你患有"）且包含"建议"；不含临床判定词（"正常""异常""目标"，NFR-11） | FR-ALERT-06、NFR-11 |
| T-ALERT-24 | 编辑记录场景：`history` 中不含本记录自身（由调用方保证，测试 `evaluate` 不因自身重复而误判） | FR-RECORD-03 |
| T-ALERT-25 | 返回的每条 Alert 字段完整（ruleId/level/metric/message/value/threshold） | §2 |
| T-ALERT-26 | 已废弃（复测，FR-ENTRY-13 撤回） | — |
| T-ALERT-27 | 已废弃（复测代表值，FR-ALERT-08 撤回） | — |
| T-ALERT-28 | 已废弃（复测例外撤回；同日任一条偏高仍按 T-ALERT-11） | — |
| T-ALERT-29 | AR-HR-03 / AR-HR-04 文案为"心率"（中性），不出现"静息" | 02 §3.1 |
| T-ALERT-30 | AR-BP-03、AR-BP-04 文案使用"当前设置的参考值"，不出现"目标" | NFR-11 |
| T-ALERT-31 | `symptoms` 为 `["none"]` 或为空 → 不产生症状类预警 | 02 §4 说明 |
| T-ALERT-32 | AR-SYM-03（卒中表现）：有或无 `strokeOnsetAt`，级别均为 urgent，输出相同 | 02 §4、FR-ENTRY-12 |

### 2.4 首页状态（`core/status.js`）——T-STAT

| 编号 | 用例 | 对应 |
|---|---|---|
| T-STAT-01 | 今天有早上记录、无晚上记录 → `{morning: true, noon: false, evening: false}` | FR-ALERT-07 |
| T-STAT-02 | 最近记录 47 小时前 → 无 AR-STAT-01；48 小时前 → 触发，天数为 2 | AR-STAT-01 |
| T-STAT-03 | 无任何记录 → 不触发 AR-STAT-01 | AR-STAT-01 |
| T-STAT-04 | 23 小时前有 contact 预警 → AR-STAT-02；25 小时前 → 无；只有 notice → 无 | AR-STAT-02 |
| T-STAT-06 | 最近 24 小时有 AR-HR-02 与 AR-SYM-01 → AR-STAT-02 文案含"心率偏低、晕倒"，不含任何 `AR-` 编号；同名称去重（AR-BP-01 + AR-BP-04 只出现一次"血压偏高"） | AR-STAT-02 |
| T-STAT-05 | 备份提醒：有新记录且距上次备份 ≥ 7 天 → 显示；当天已"稍后提醒" → 不显示；从未备份且有记录满 7 天 → 显示 | FR-BACKUP-04 |

### 2.5 统计（`core/stats.js`）——T-STATS

| 编号 | 用例 | 对应 |
|---|---|---|
| T-STATS-01 | 次数、平均（1 位小数）、最高及日期、最低及日期 | FR-REPORT-03 |
| T-STATS-02 | 某指标无数据 → 次数 0，其他为 null | FR-REPORT-03 |
| T-STATS-03 | 超阈值次数按**记录保存时**的预警计算（使用 `alerts`，而非当前阈值） | FR-ALERT-04 |
| T-STATS-04 | 按时间范围过滤：起止日期包含边界（本地日期） | FR-REPORT-01 |
| T-STATS-05 | 默认范围：有上次复诊日 → 从复诊日到今天；无 → 最近 30 天 | FR-REPORT-01 |
| T-STATS-06 | 需关注事件列表：按时间倒序，包含预警与症状，`other` 症状显示其描述 | FR-REPORT-05 |
| T-STATS-07 | 1 万条记录统计耗时 < 200ms | NFR-04 |
| T-STATS-08 | 血压、心率按早 / 午 / 晚分行统计；某时段无记录 → 次数 0，其余为 null | FR-REPORT-03 |
| T-STATS-09 | 数据覆盖：区间 17 天、有记录 15 天 → 缺测 2 天，缺测日期列表正确 | FR-REPORT-03 |
| T-STATS-10 | 症状统计："今日无以上不适"、"未询问"、各症状分开计数；"未询问"不计入"无不适" | FR-REPORT-11 |
| T-STATS-11 | 需关注事件列表不含 `none` 与"未询问"记录 | FR-REPORT-05 |
| T-STATS-12 | 判定阈值清单：列出本期使用的阈值数值与来源；记录的快照阈值与当前阈值不同时，以快照为准 | FR-REPORT-10 |
| T-STATS-13 | 次数按记录条数计算；超出范围次数按记录保存时的预警计算 | FR-REPORT-03、FR-ALERT-04 |

### 2.6 图表几何（`core/chart.js`）——T-CHART

| 编号 | 用例 | 对应 |
|---|---|---|
| T-CHART-01 | Y 轴范围 = 数据与参考范围并集，上下各留 10% | 05 §4 |
| T-CHART-02 | 点的 x 坐标按实际时间线性映射；同一天两条记录 x 不同 | 05 §4 |
| T-CHART-03 | 超阈值点带"超出提示范围"标记（▲，见 T-CHART-07） | FR-TREND-02 |
| T-CHART-04 | 空数据 → 返回空状态标记，不抛错；单点数据 → 正常绘制 | 05 §4 |
| T-CHART-05 | 输出 SVG 字符串不包含任何用户文本（只含数字与固定标签） | SEC-05 |
| T-CHART-06 | X 轴刻度：7 天按日、30 天按周、全部按月 | 05 §4 |
| T-CHART-07 | 超阈值点输出 ▲ 形状标记（形状与颜色同时区分） | FR-TREND-02、NFR-03 |
| T-CHART-08 | 参考范围图例为"参考范围（当前设置）"；SVG 不含"正常""异常"字样 | NFR-11 |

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
| T-BACKUP-14 | 导出的内层 JSON 完整保留新增字段（`strokeOnsetAt`、`valueConfirmed`、`lastRevision`），解密后逐字段相等 | 03 §2.1、§5.2 |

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
| T-STORE-08 | 编辑后 `lastRevision` 持久化，编辑前的数值可读回 | FR-RECORD-03 |
| T-STORE-09 | 已废弃（复测关联撤回） | — |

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
| T-E2E-01 | 打开首页 → 录入四项未超出提示范围的值 → 保存 → 结果卡显示"各项未超出提示范围" → 点"知道了" → 表单清空、记录页出现该条 | FR-ENTRY、FR-ENTRY-09、FR-RECORD-01 |
| T-E2E-02 | 录入心率 38 → 出现全屏紧急提示，含 `tel:120` 链接 → 点"我知道了"关闭 | FR-ALERT-02 |
| T-E2E-03 | 录入收缩压 300 → 显示"请检查数值"与确认面板；选"去修改"→ 未保存；再次录入并选"确认无误，仍然保存" → 保存成功，并触发 AR-BP-01 | FR-ENTRY-07 |
| T-E2E-04 | 编辑记录把心率改为 45 → 记录页出现联系医生标记，记录显示"已修改"，可查看修改前的心率 | FR-RECORD-03 |
| T-E2E-05 | 删除记录需页面内二次确认 | FR-RECORD-04 |
| T-E2E-06 | 导出备份 → 清除全部数据 → 导入备份（覆盖）→ 记录恢复 | FR-BACKUP |
| T-E2E-07 | 导入时输错密码 → 提示错误，现有数据不变 | FR-BACKUP-02 |
| T-E2E-08 | 加载完成后切换为离线 → 刷新页面仍可打开并录入 | FR-PWA-02 |
| T-E2E-09 | 汇总页打印媒体模拟：导航、按钮隐藏；统计表与 4 张缩略图存在 | FR-REPORT-07 |
| T-E2E-10 | 全程拦截网络请求：除同源 `/tavr/` 资源外无任何请求 | NFR-01 |
| T-E2E-11 | 字号切到"特大"后，录入页无横向滚动 | NFR-03 |
| T-E2E-12 | 阈值设置违反一致性约束时无法保存并提示 | FR-SET-03 |
| T-E2E-13 | 录入页顶部 `tel:120` 按钮常驻可见，未保存时即可点击 | FR-ENTRY-14 |
| T-E2E-14 | 选中"胸痛/胸闷" → 症状区下方立即出现红色 [拨打 120]（未保存）；取消选中后按钮消失 | FR-ENTRY-14 |
| T-E2E-15 | 选中"今日无以上不适" → 其他症状被清空并禁用；再选任一其他症状 → "今日无以上不适"自动取消 | FR-ENTRY-04 |
| T-E2E-16 | 选中"头晕"等症状但未填指标 → 保存成功（症状即可保存）；未勾选任何项且未填指标 → 保存被阻止并提示 | FR-ENTRY-01 |
| T-E2E-17 | 无预警保存后结果卡停留 10 秒仍在（无自动清空）；点"知道了"后清空，记录人保持不变 | FR-ENTRY-09 |
| T-E2E-18 | 10 分钟内再录一条 → 出现"确定再记一条吗？"面板；选 [取消] → 未保存；选 [确定再记] → 保存成功 | FR-ENTRY-10 |
| T-E2E-19 | 选中"肢体无力/口歪/说话不清" → 出现"何时开始？"时间选择；不填直接保存成功 | FR-ENTRY-12 |
| T-E2E-20 | 特大字号（24px）+ 360px 宽：录入页无横向滚动；保存按钮与 [拨打 120] 均未被底部导航遮挡 | NFR-03、05 §10 |
| T-E2E-21 | 设置起搏下限 L = 55 → 点 [一键应用] → `hr.low` 变为 50，来源仍为"通用默认" | FR-ALERT-05 |
| T-E2E-22 | 汇总页含时段行（早/午/晚）、数据覆盖（有记录天数、缺测日期）、阈值清单及来源、"未询问"计数 | FR-REPORT-03/10/11 |
| T-E2E-23 | 汇总页"想问医生的问题"卡片为块级盒子：边框完整包住标签与文本框，不出现行内碎片边框 | 05 §6 |
| T-E2E-24 | 录入页顶部今日状态以"今天已记录："开头；时段单选组的可见标题与无障碍名称均为"这条记录属于" | FR-ALERT-07、FR-ENTRY-03、05 §3 |
| T-E2E-25 | 录入页血压输入框标签为"高压（收缩压，mmHg）""低压（舒张压，mmHg）"；症状项为"头晕/眼前发黑""晕倒""心慌/心跳不齐"，页面不出现"黑矇""晕厥""心悸" | FR-ENTRY-01/04、05 §3 |
| T-E2E-26 | 打开录入页 → 测量时间框已预填当前时间（与本机时间相差 ≤ 1 分钟）；"今天已记录"位于"测量时间"块内；把时间改为昨天 08:00 → 时段自动为早，保存后记录显示该时间；保存并点"知道了"后时间框恢复为当前时间 | FR-ENTRY-02、FR-ENTRY-03、FR-ALERT-07、05 §3 |
| T-E2E-27 | 设置页卡片默认收起并显示摘要；全部收起时 412×860 下页面高度不超过一屏；点标题展开/收起；顺序为 字号 → 患者信息 → 用药 → 阈值 → 数据与备份 → 关于 → 从备份恢复 → 清除全部数据；未填手术日期时患者信息卡默认展开；横幅 [去备份] 跳转后"数据与备份"卡展开 | 05 §7 |

## 3. 需求覆盖矩阵（摘要）

| 需求模块 | 单元/存储/静态 | 端到端 | 真机 |
|---|---|---|---|
| ENTRY | T-DATE、T-MODEL | T-E2E-01/03/13~20/24~26 | ✓ |
| ALERT | T-ALERT、T-STAT | T-E2E-02/04 | ✓ |
| TREND | T-CHART | — | ✓ |
| RECORD | T-STORE-03/04 | T-E2E-01/04/05 | ✓ |
| REPORT | T-STATS、T-CHART-07~08 | T-E2E-09/22/23 | ✓（打印 PDF） |
| SETTINGS | T-MODEL-10~13、T-MODEL-22、T-STORE-06 | T-E2E-12/21 | ✓ |
| BACKUP | T-BACKUP、T-STORE-05/07 | T-E2E-06/07 | ✓（真机下载/选择文件） |
| PWA | T-ENV、T-PWA | T-E2E-08 | ✓（安装、离线、更新） |
| 隐私 | T-PRIV、T-UI-XSS-01 | T-E2E-10 | — |

## 4. 真机验收清单（患者安卓手机）

每个迭代结束、合并到 `main` 前，在预览地址上执行与该迭代相关的项（见 08 §2）：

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
| UAT-11 | 特大字号、360px 宽手机上，患者独立完成一次含"今日无以上不适"、卒中时间选择的录入，所有按钮可点中，无遮挡 |
| UAT-12 | 患者能看懂"请检查数值"面板，并能正确选择"去修改"或"确认无误，仍然保存"（用虚构的超范围数值练习） |
