// 首页状态（02 §6，AR-STAT；纯函数，now 注入）
import { localDateKey, periodOf } from './dates.js';

const HOUR_MS = 3_600_000;

/** FR-ALERT-07：今天早 / 午 / 晚各时段是否已有记录 */
export function todayPeriods(records, now) {
  const today = localDateKey(now);
  const out = { morning: false, noon: false, evening: false };
  for (const r of records) {
    if (localDateKey(r.measuredAt) !== today) continue;
    const p = r.period ?? periodOf(new Date(r.measuredAt));
    if (p in out) out[p] = true;
  }
  return out;
}

/** AR-STAT-01 / AR-STAT-02（02 §6，不随记录保存） */
export function statusAlerts(records, now) {
  const out = [];
  if (records.length === 0) return out;
  const latest = Math.max(...records.map((r) => Date.parse(r.measuredAt)));
  const hours = (now.getTime() - latest) / HOUR_MS;
  if (hours >= 48) {
    const days = Math.floor(hours / 24);
    out.push({
      ruleId: 'AR-STAT-01',
      level: 'notice',
      message: `已经 ${days} 天没有记录了。建议尽快补录。`,
    });
  }
  const recent = records.filter((r) => {
    const h = (now.getTime() - Date.parse(r.measuredAt)) / HOUR_MS;
    return h >= 0 && h < 24;
  });
  const flagged = recent
    .flatMap((r) => (r.alerts ?? []).map((a) => a))
    .filter((a) => a.level === 'urgent' || a.level === 'contact');
  if (flagged.length > 0) {
    const summary = [...new Set(flagged.map((a) => a.ruleId))].join('、');
    out.push({
      ruleId: 'AR-STAT-02',
      level: flagged.some((a) => a.level === 'urgent') ? 'urgent' : 'contact',
      message: `最近 24 小时有需要关注的情况：${summary}。建议查看并按提示处理。`,
    });
  }
  return out;
}

const REPEAT_WINDOW_MS = 10 * 60_000;

/** FR-ENTRY-10：10 分钟内（不含边界）是否已有记录，用于"确定再记一条吗？"面板 */
export function hasRecentRecord(records, now) {
  return records.some((r) => {
    const diff = now.getTime() - Date.parse(r.measuredAt);
    return diff >= 0 && diff < REPEAT_WINDOW_MS;
  });
}
