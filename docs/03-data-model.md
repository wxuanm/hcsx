# 03 数据模型

> 状态：v1.1 草案（设计 review 修订）· 数据结构版本 `schemaVersion = 1`。尚未发布任何版本，本次修订直接并入 v1 结构，无需迁移。
> 实现：`tavr/js/core/model.js`（校验、默认值、迁移，纯函数）、`tavr/js/store/db.js`（IndexedDB 读写）

## 1. 存储总览

全部数据保存在浏览器 IndexedDB，**不上传任何服务器**。

| 项 | 值 |
|---|---|
| 数据库名 | `tavr-monitor` |
| 数据库版本 | `1`（IndexedDB 版本号，与 `schemaVersion` 同步递增） |
| 对象仓库 | `records`、`settings`、`meta` |

| 仓库 | 主键 | 索引 | 内容 |
|---|---|---|---|
| `records` | `id` | `measuredAt`（非唯一） | 测量记录，每条一个对象 |
| `settings` | 固定键 `"settings"` | — | 单个设置对象 |
| `meta` | `key` | — | 运行元数据：上次备份时间、提醒关闭时间等 |

## 2. 记录（Record）

### 2.1 字段

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | `crypto.randomUUID()` 生成 |
| `measuredAt` | string | 是 | 测量时间，ISO 8601 带时区偏移，如 `2026-12-07T08:15:00+08:00` |
| `period` | `"morning"` \| `"noon"` \| `"evening"` | 是 | 时段，默认按 FR-ENTRY-03 自动判定 |
| `sys` | integer \| null | 否 | 收缩压 mmHg |
| `dia` | integer \| null | 否 | 舒张压 mmHg |
| `hr` | integer \| null | 否 | 心率 次/分 |
| `weight` | number \| null | 否 | 体重 kg，1 位小数 |
| `temp` | number \| null | 否 | 体温 ℃，1 位小数 |
| `symptoms` | string[] | 是 | 症状代码数组，可为空（代码见 02 文档 §4） |
| `strokeOnsetAt` | string \| null | 否 | 卒中表现首次出现时间，ISO 8601；仅当 `symptoms` 含 `stroke_signs` 时有意义，不晚于 `measuredAt`。留空即"不清楚"（FR-ENTRY-12） |
| `valueConfirmed` | boolean | 是 | 超出合理录入范围的数值是否经用户二次确认后保存，默认 `false`（FR-ENTRY-07） |
| `lastRevision` | object \| null | 是 | 最近一次编辑前的版本，默认 `null`。结构：`{ "at": ISO 时间, "measuredAt", "sys", "dia", "hr", "weight", "temp", "symptoms", "symptomOther", "strokeOnsetAt", "recorder", "note" }`。每次编辑覆盖为编辑前的版本；仅保存无变化不写入（FR-RECORD-03） |
| `symptomOther` | string | 否 | `symptoms` 含 `other` 时的描述，≤ 100 字 |
| `recorder` | `"patient"` \| `"family"` | 是 | 记录人 |
| `note` | string | 否 | 备注，≤ 500 字 |
| `alerts` | Alert[] | 是 | 保存时的预警结果（结构见 02 文档 §2），可为空数组 |
| `thresholdsSnapshot` | object | 是 | 评估时使用的阈值（仅数值，不含 `source`） |
| `createdAt` | string | 是 | ISO 8601 |
| `updatedAt` | string | 是 | ISO 8601；编辑时更新 |

### 2.2 校验规则

**合理录入范围**（超出则拒绝保存，提示"请检查数值"——防止录入错误，如漏了小数点）：

| 字段 | 范围 | 精度 |
|---|---|---|
| `sys` | 50–260 | 整数 |
| `dia` | 30–160 | 整数 |
| `hr` | 20–250 | 整数 |
| `weight` | 20.0–250.0 | 0.1 |
| `temp` | 33.0–43.0 | 0.1 |

**其他校验**

- 至少一个指标有值，或 `symptoms` 非空（含 `none`，即"今日无以上不适"）（FR-ENTRY-01）。
- `sys` 与 `dia` 同时存在时，必须 `sys > dia`。
- `measuredAt` 不得晚于当前时间 5 分钟以上（FR-ENTRY-02）。
- 小数输入超过 1 位时四舍五入到 1 位（不报错）。
- 输入兼容中文全角数字和全角小数点（`３６．５` → `36.5`）。
- `symptoms` 只能包含已定义的代码，且不重复。

- 超出合理范围的字段（见上表）：列入 `needsConfirmation`。若 `valueConfirmed = false`，**不允许保存**，界面提示"请检查数值"并提供二次确认；用户确认后写入 `valueConfirmed = true`，`needsConfirmation` 为空，方可保存。
- `strokeOnsetAt` 不得晚于 `measuredAt`。
- `symptoms` 含 `none` 时，不得同时含其他代码（与界面互斥规则一致）。
- 编辑记录时，若可编辑字段有变化，将修改前版本写入 `lastRevision`（覆盖旧值）；无变化（仅保存）不写入。

校验函数返回 `{ ok: boolean, errors: { [field]: message }, needsConfirmation: string[] }`，由界面逐字段显示。`ok` 为 `false` 表示存在硬性错误；保存条件为 `ok` 且 `needsConfirmation` 为空（或用户已确认）。

### 2.3 示例

```json
{
  "id": "0b8e7c1e-2f43-4c1a-9a51-3c1f0c7d9e21",
  "measuredAt": "2026-12-07T08:15:00+08:00",
  "period": "morning",
  "sys": 132, "dia": 78, "hr": 47,
  "weight": 61.4, "temp": 36.6,
  "symptoms": ["dizziness"],
  "strokeOnsetAt": null,
  "valueConfirmed": false, "lastRevision": null,
  "symptomOther": "",
  "recorder": "patient",
  "note": "",
  "alerts": [
    { "ruleId": "AR-HR-02", "level": "contact", "metric": "hr", "value": 47, "threshold": 50,
      "message": "心率 47 次/分，低于 50。TAVR 术后可能出现传导阻滞，建议尽快联系医生，并做心电图检查。" },
    { "ruleId": "AR-SYM-05", "level": "contact", "metric": "symptom", "value": null, "threshold": null,
      "message": "出现头晕或眼前发黑。注意防跌倒，建议联系医生，必要时做心电图。" }
  ],
  "thresholdsSnapshot": { "hr.low": 50, "...": "..." },
  "createdAt": "2026-12-07T08:16:02+08:00",
  "updatedAt": "2026-12-07T08:16:02+08:00"
}
```

## 3. 设置（Settings）

```json
{
  "schemaVersion": 1,
  "patient": {
    "name": "",
    "birthYear": 1948,
    "sex": "male",
    "surgeryDate": "2026-11-20",
    "valveType": "",
    "pacemaker": false,
    "pacemakerLowerRate": null,
    "lastVisitDate": null,
    "nextVisitDate": null
  },
  "medications": [
    { "id": "…", "name": "阿司匹林", "dosage": "100mg 每日1次" }
  ],
  "thresholds": {
    "hr.urgentLow": { "value": 40, "source": "default" },
    "...": "（键与默认值见 02 文档 §5）"
  },
  "questionsForDoctor": "",
  "ui": {
    "fontScale": "large",
    "lastRecorder": "patient"
  }
}
```

| 字段 | 说明 |
|---|---|
| `patient.sex` | `"male"` \| `"female"` \| `""`（未填） |
| `patient.*Date` | `YYYY-MM-DD` 本地日期或 `null` |
| `ui.fontScale` | `"normal"` \| `"large"` \| `"xlarge"`，默认 `"large"` |
| `thresholds` | 必须包含 02 文档 §5 的全部键；缺失的键在读取时用默认值补齐 |

首次启动时写入默认设置（`patient` 各字段为空、阈值全为默认值）。

## 4. 元数据（meta）

| key | value 类型 | 说明 |
|---|---|---|
| `lastBackupAt` | ISO string \| null | 最近一次成功导出备份的时间 |
| `backupReminderSnoozedOn` | `YYYY-MM-DD` \| null | 当天点了"稍后提醒" |
| `installPromptDismissedAt` | ISO string \| null | 关闭"安装到桌面"引导的时间（7 天后再提示） |
| `recordsChangedSinceBackup` | boolean | 上次备份后是否有新增/修改/删除 |

## 5. 备份文件格式（`.tavrbak`）

### 5.1 外层（明文 JSON）

```json
{
  "format": "tavr-backup",
  "formatVersion": 1,
  "createdAt": "2026-12-07T21:00:00+08:00",
  "kdf": { "name": "PBKDF2", "hash": "SHA-256", "iterations": 600000, "salt": "<base64, 16 字节>" },
  "cipher": { "name": "AES-GCM", "iv": "<base64, 12 字节>" },
  "data": "<base64 密文>"
}
```

- 外层**不包含**任何患者信息（不含记录数、姓名、日期范围），以免文件泄露时暴露信息。`createdAt` 只是备份时间。
- 密钥：`PBKDF2(password, salt, 600000, SHA-256) → AES-GCM 256 位`。
- 每次导出使用新的随机 `salt` 和 `iv`。
- 解密失败（AES-GCM 认证不通过）统一提示"密码错误或文件已损坏"。

### 5.2 内层（解密后的 JSON）

```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-12-07T21:00:00+08:00",
  "appVersion": "1.0.0",
  "settings": { "...": "完整 Settings 对象" },
  "records": [ "...全部 Record..." ]
}
```

导入时：先按 `schemaVersion` 迁移到当前版本，再逐条校验；任意一条校验失败则整体拒绝导入并报告第几条有问题（不做部分导入）。

### 5.3 文件名

`tavr-backup-YYYYMMDD-HHmm.tavrbak`（不含姓名）。

## 6. 版本迁移

- `schemaVersion` 记录在 Settings 和备份内层中。
- 迁移函数位于 `model.js`：`migrate(data, fromVersion) → data`，按 `1→2→3…` 逐级执行。
- IndexedDB 的 `onupgradeneeded` 中只做对象仓库/索引的结构变更；字段级数据迁移在打开数据库后、首次读取前统一执行，并在一个事务中完成。
- **每个迁移都必须有测试**：给定旧版本样例数据 → 断言新版本结构。
- 应用读到**高于自身**的 `schemaVersion`（例如导入了新版本导出的备份）时，拒绝导入并提示"请先更新应用"。
- 本版本（2026-12-07 修订）在 `schemaVersion = 1` 内直接定义字段，因尚未发布，不存在需要迁移的旧数据。发布后再新增字段须递增 `schemaVersion` 并提供迁移。

## 7. 派生数据（不存储，实时计算）

| 数据 | 计算位置 | 说明 |
|---|---|---|
| 术后第 N 天 | `core/dates.js` | `N = 本地日期差(今天, surgeryDate)`；手术当天为第 0 天 |
| 年龄 | `core/dates.js` | 当前年份 − 出生年份 |
| 指标统计 | `core/stats.js` | 次数 / 平均 / 最高（含日期）/ 最低（含日期）/ 超阈值次数 |
| 体重 3 日 / 7 日变化 | `core/alerts.js` | 与 AR-WT 规则共用同一函数 |
| 晨起统计 | `core/stats.js` | 血压、心率另加"晨起"行，取 `period = morning` 的记录 |
| 数据覆盖 | `core/stats.js` | 统计区间内有记录天数、缺测天数 |
| 症状统计 | `core/stats.js` | `none`（今日无以上不适）、未询问（`symptoms` 为空）、各症状分开计数 |
| 报告分组依据 | `core/dates.js` | 按自然日（本地时间 00:00 起算）分组；00:00–03:59 的记录计入其自然日（可能与其所属时段"晚"不在同一天，报告中注明） |
| 今日状态 | `core/status.js` | AR-STAT 规则 |
