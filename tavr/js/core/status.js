// 首页状态（02 §6，AR-STAT；纯函数，now 注入）
import { localDateKey, periodOf } from './dates.js';

const HOUR_MS = 3_600_000;

/** AR-STAT-02 摘要用的通俗名称（02 §6 对照表），不向用户显示规则编号 */
const SUMMARY_NAME = {
  'AR-HR-01': '心率偏低',
  'AR-HR-02': '心率偏低',
  'AR-HR-03': '心率偏高',
  'AR-HR-04': '心率偏高',
  'AR-BP-01': '血压偏高',
  'AR-BP-02': '血压偏低',
  'AR-BP-03': '血压偏高',
  'AR-BP-04': '血压偏高',
  'AR-WT-01': '体重增加',
  'AR-WT-02': '体重增加',
  'AR-WT-03': '体重下降',
  'AR-TEMP-01': '体温偏高',
  'AR-TEMP-02': '体温偏高',
  'AR-TEMP-03': '体温偏高',
  'AR-TEMP-04': '体温偏低',
  'AR-SYM-01': '晕倒',
  'AR-SYM-02': '胸痛/胸闷',
  'AR-SYM-03': '肢体无力/口歪/说话不清',
  'AR-SYM-04': '气短/憋气',
  'AR-SYM-05': '头晕/眼前发黑',
  'AR-SYM-06': '心慌/心跳不齐',
  'AR-SYM-07': '穿刺口异常',
  'AR-SYM-08': '出血',
  'AR-SYM-09': '下肢水肿',
};

/** FR-ALERT-07：某自然日（`YYYY-MM-DD`）早 / 午 / 晚各时段的记录条数 */
export function periodCounts(records, dateKey) {
  const out = { morning: 0, noon: 0, evening: 0 };
  for (const r of records) {
    if (localDateKey(r.measuredAt) !== dateKey) continue;
    const p = r.period ?? periodOf(new Date(r.measuredAt));
    if (p in out) out[p] += 1;
  }
  return out;
}

const PERIOD_NAME = { morning: '早上', noon: '中午', evening: '晚上' };

/** 05 §3：时段选择框选项文字，如"早上 · 今天已记 1 次""晚上 · 12月8日还没记" */
export function periodOptionLabel(period, count, dateKey, todayKey) {
  const [, m, d] = dateKey.split('-').map(Number);
  const day = dateKey === todayKey ? '今天' : `${m}月${d}日`;
  return `${PERIOD_NAME[period]} · ${day}${count > 0 ? `已记 ${count} 次` : '还没记'}`;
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
    const ids = [...new Set(flagged.map((a) => a.ruleId))].sort();
    const summary = [...new Set(ids.map((id) => SUMMARY_NAME[id] ?? '其他情况'))].join('、');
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
