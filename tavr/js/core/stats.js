// 统计与报告派生数据（03 §7、02、FR-REPORT-01~11）。纯函数；时间与范围由参数注入。
import { localDateKey, calendarDaysBetween, shiftDateKey, periodOf } from './dates.js';

const round1 = (n) => Math.round(Number((n * 10).toFixed(6))) / 10;

/** 默认范围（FR-REPORT-01、T-STATS-05）：有上次复诊日 → 复诊日至今；否则最近 30 天 */
export function rangeFor({ lastVisitDate, today }) {
  const toKey = localDateKey(today);
  if (lastVisitDate) {
    return { from: lastVisitDate, to: toKey, label: '上次复诊日至今' };
  }
  return { from: shiftDateKey(toKey, -30), to: toKey, label: '最近 30 天' };
}

/** 按本地日期键过滤（起止包含边界，T-STATS-04） */
export function inRange(records, range) {
  return records.filter((r) => {
    const k = localDateKey(r.measuredAt);
    return k >= range.from && k <= range.to;
  });
}

/**
 * 单指标统计（T-STATS-01~03、13）。
 * @param {object[]} records
 * @param {string} field      'sys' | 'dia' | 'hr' | 'weight' | 'temp'
 * @param {{metric?: string}} [opts]  超阈值判定使用记录保存时的 alerts（metric 为判定所属的指标组）
 */
export function metricStats(records, field, opts = {}) {
  const vals = records.filter((r) => r[field] != null);
  const count = vals.length;
  if (count === 0) return { count: 0, mean: null, max: null, min: null, over: 0 };

  const sum = vals.reduce((acc, r) => acc + r[field], 0);
  let max = vals[0];
  let min = vals[0];
  for (const r of vals) {
    if (r[field] > max[field]) max = r;
    if (r[field] < min[field]) min = r;
  }
  const over = vals.filter((r) => overAtSave(r, opts.metric ?? metricOf(field))).length;
  return {
    count,
    mean: round1(sum / count),
    max: { value: max[field], date: localDateKey(max.measuredAt) },
    min: { value: min[field], date: localDateKey(min.measuredAt) },
    over,
  };
}

const METRIC_OF_FIELD = { sys: 'bp', dia: 'bp', hr: 'hr', weight: 'weight', temp: 'temp' };
const metricOf = (field) => METRIC_OF_FIELD[field];

/** 记录保存时是否有该指标组的预警（T-STATS-03：不用当前阈值重算） */
function overAtSave(record, metric) {
  return (record.alerts ?? []).some((a) => a.metric === metric && (a.level === 'urgent' || a.level === 'contact' || a.level === 'notice'));
}

/**
 * 早 / 午 / 晚分行统计（T-STATS-08、FR-REPORT-03 晨起行）。
 */
export function periodStats(records, field) {
  const byPeriod = { morning: [], noon: [], evening: [] };
  for (const r of records) {
    const p = r.period ?? periodOf(new Date(r.measuredAt));
    if (p in byPeriod) byPeriod[p].push(r);
  }
  return {
    morning: metricStats(byPeriod.morning, field),
    noon: metricStats(byPeriod.noon, field),
    evening: metricStats(byPeriod.evening, field),
  };
}

/** 数据覆盖（T-STATS-09、T-DATE-06）：区间内有记录的天数与缺测日期 */
export function coverage(records, range) {
  const totalDays = calendarDaysBetween(`${range.from}T12:00:00`, `${range.to}T12:00:00`) + 1;
  const have = new Set(records.map((r) => localDateKey(r.measuredAt)).filter((k) => k >= range.from && k <= range.to));
  const missingDates = [];
  for (let i = 0; i < totalDays; i += 1) {
    const k = shiftDateKey(range.from, i);
    if (!have.has(k)) missingDates.push(k);
  }
  return { totalDays, recordedDays: have.size, missingDates };
}

/**
 * 症状统计（T-STATS-10、FR-REPORT-11）。
 * "未询问"= symptoms 为空数组；"今日无以上不适"= none；其余各症状分开计数。
 */
export function symptomCounts(records) {
  const out = { none: 0, unasked: 0 };
  for (const r of records) {
    const syms = r.symptoms ?? [];
    if (syms.length === 0) {
      out.unasked += 1;
      continue;
    }
    for (const s of syms) out[s] = (out[s] ?? 0) + 1;
  }
  return out;
}

/** 需关注事件（T-STATS-06、T-STATS-11）：预警与症状，时间倒序；不含 none 与未询问 */
export function attentionEvents(records, symptomLabel = (c, r) => (c === 'other' && r.symptomOther ? `其他（${r.symptomOther}）` : c)) {
  const events = [];
  for (const r of records) {
    const date = localDateKey(r.measuredAt);
    const time = r.measuredAt.slice(11, 16);
    const syms = (r.symptoms ?? []).filter((c) => c !== 'none');
    if (syms.length > 0) {
      events.push({ date, time, at: r.measuredAt, text: `症状：${syms.map((c) => symptomLabel(c, r)).join('、')}` });
    }
    for (const a of r.alerts ?? []) {
      events.push({ date, time, at: r.measuredAt, text: a.message, level: a.level });
    }
  }
  events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return events;
}

/**
 * 判定阈值清单（FR-REPORT-10、T-STATS-12）：采用记录快照；无快照的记录使用当前设置。
 * 返回每个阈值键的数值与来源（来源取当前设置中的 source，快照不含来源）。
 */
export function thresholdLines({ records, currentSettings }) {
  const latest = [...records].sort((a, b) => (a.measuredAt < b.measuredAt ? 1 : -1))[0];
  const snap = latest?.thresholdsSnapshot ?? {};
  return Object.entries(currentSettings.thresholds).map(([key, cur]) => ({
    key,
    value: key in snap ? snap[key] : cur.value,
    source: cur.source,
  }));
}
