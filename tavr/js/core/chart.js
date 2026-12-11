// 趋势图几何与体重变化（05 §4、FR-TREND-01~04、FR-TREND-07~10）。纯函数，不产生 HTML 字符串（SEC-05 由 ui 层生成 SVG）。
import { localDateKey, shiftDateKey, calendarDaysBetween } from './dates.js';

const PAD_RATIO = 0.1;
/** 缺测断线的间隔上限（05 §4.4、ADR-024）：超过 36 小时断开，等于不断开 */
export const MAX_GAP_MS = 36 * 3600 * 1000;
/** 绘图区边距（05 §4.1）：左侧 Y 刻度列，右侧线末端名称，底部 X 日期。四张图相同（T-CHART-16） */
export const PLOT = { left: 34, right: 48, top: 10, bottom: 24 };
const DEFAULT_LABEL_GAP = 14;

/**
 * 计算一张折线图的几何（T-CHART-01~16）。
 * @param {object} p
 * @param {{t: number, value: number, measuredAt: string, field?: string, flagAbove?: number, flagBelow?: number}[]} p.points
 *   每个点可带自己的判定线 flagAbove/flagBelow（例如舒张压用舒张压阈值）；缺省时用图级判定线
 * @param {number} [p.refLow]  参考范围带下沿；与 refHigh 同时给出才画带
 * @param {number} [p.refHigh]
 * @param {number} p.width     整张 SVG 的宽（含边距）
 * @param {number} p.height    整张 SVG 的高（含边距）
 * @param {number} [p.tFrom]   X 轴起点（时间范围起始日 00:00）；缺省时取数据范围
 * @param {number} [p.tTo]     X 轴终点（结束日 24:00）
 * @param {{value: number, kind: 'band'|'line'}[]} [p.thresholds]  本图画出的阈值线；缺省时取 refLow/refHigh
 * @param {number} [p.minSpan] Y 轴最小跨度（留白前，T-CHART-10）
 * @param {number} [p.minLabelGap] 文字最小纵向间距（刻度避让、线末端名称避让）
 * @param {Record<string, string>} [p.endLabels] 字段 → 线末端名称（固定文字，T-CHART-15）
 * @param {number} [p.flagAbove] 图级判定线
 * @param {number} [p.flagBelow]
 */
export function chartGeometry({
  points, refLow, refHigh, width, height, tFrom, tTo, thresholds, minSpan = 0,
  minLabelGap = DEFAULT_LABEL_GAP, endLabels, flagAbove = refHigh, flagBelow = refLow,
}) {
  const legend = { reference: '参考范围（当前设置）', flag: '▲ 超出提示范围' };
  const hasBand = Number.isFinite(refLow) && Number.isFinite(refHigh);
  const lines = thresholds ?? (hasBand ? [{ value: refLow, kind: 'band' }, { value: refHigh, kind: 'band' }] : []);
  if (!points || points.length === 0) {
    return { empty: true, points: [], legend, yMin: refLow, yMax: refHigh };
  }

  const plot = { left: PLOT.left, right: width - PLOT.right, top: PLOT.top, bottom: height - PLOT.bottom };

  // Y 轴：数据与本图所有阈值线的并集；跨度不足时以中点为中心扩展到最小跨度；上下各留 10%（T-CHART-01/10/13）
  const values = [...points.map((p) => p.value), ...lines.map((l) => l.value)];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi - lo < minSpan) {
    const mid = (lo + hi) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const span = hi - lo || 1;
  const yMin = lo - span * PAD_RATIO;
  const yMax = hi + span * PAD_RATIO;

  // X 轴：按时间范围线性映射，点与日期刻度共用同一映射（T-CHART-02/09/16）
  const times = points.map((p) => p.t);
  const x0 = Number.isFinite(tFrom) ? tFrom : Math.min(...times);
  const x1 = Number.isFinite(tTo) ? tTo : Math.max(...times);
  const plotW = plot.right - plot.left;
  const plotH = plot.bottom - plot.top;
  const toX = (t) => (x1 > x0 ? plot.left + ((t - x0) / (x1 - x0)) * plotW : plot.left + plotW / 2);
  const toY = (v) => plot.bottom - ((v - yMin) / (yMax - yMin)) * plotH;

  const outPoints = points.map((p) => {
    const above = p.flagAbove ?? flagAbove ?? Infinity;
    const below = p.flagBelow ?? flagBelow ?? -Infinity;
    const flag = p.value > above || p.value < below;
    const out = { x: toX(p.t), y: toY(p.value), value: p.value, measuredAt: p.measuredAt };
    if (p.field) out.field = p.field;
    out.flag = flag;
    // 形状 + 颜色同时区分（FR-TREND-02、NFR-03）
    out.shape = flag ? 'triangle' : 'circle';
    return out;
  });

  // 阈值数值（T-CHART-12）：同值只标一次；与阈值数值太近的普通刻度隐藏
  const thresholdLabels = [];
  for (const l of lines) {
    if (thresholdLabels.some((x) => x.value === l.value)) continue;
    thresholdLabels.push({ value: l.value, label: String(l.value), y: toY(l.value) });
  }
  const thresholdLines = lines.filter((l) => l.kind === 'line').map((l) => ({ value: l.value, y: toY(l.value) }));
  const yTicks = niceTicks(yMin, yMax).map((t) => {
    const y = toY(t.value);
    return { ...t, y, hidden: thresholdLabels.some((l) => Math.abs(l.y - y) < minLabelGap) };
  });

  // 按字段分段（T-CHART-14）
  const byField = new Map();
  points.forEach((p, i) => {
    const key = p.field ?? 'value';
    if (!byField.has(key)) byField.set(key, []);
    byField.get(key).push({ t: p.t, out: outPoints[i] });
  });
  const segments = [];
  for (const [field, list] of byField) {
    list.sort((a, b) => a.t - b.t);
    for (const seg of splitSegments(list)) segments.push({ field, points: seg.map((s) => s.out) });
  }

  // 线末端名称（T-CHART-15）：最后一点右侧，纵向避让
  const ends = [];
  for (const [field, text] of Object.entries(endLabels ?? {})) {
    const list = byField.get(field);
    if (!list) continue;
    const last = list.at(-1).out;
    ends.push({ field, text, x: last.x + 8, y: last.y });
  }
  const endOut = spreadLabels(ends, minLabelGap, plot.top, plot.bottom);

  return {
    empty: false,
    yMin,
    yMax,
    plot,
    toX,
    toY,
    refBand: hasBand ? { y1: toY(refHigh), y2: toY(refLow) } : null,
    legend,
    points: outPoints,
    yTicks,
    thresholdLabels,
    thresholdLines,
    segments,
    endLabels: endOut,
  };
}

/**
 * Y 轴整齐刻度（T-CHART-11、05 §4.1）：步长取 {1,2,5}×10ⁿ 中使个数 ≤ 6 的最小值；不足 3 个时退回上一档。
 * @returns {{value: number, label: string}[]}
 */
export function niceTicks(lo, hi) {
  if (!(hi > lo)) return [{ value: lo, label: String(lo) }];
  const count = (step) => Math.floor(hi / step + 1e-9) - Math.ceil(lo / step - 1e-9) + 1;
  const steps = [];
  const e0 = Math.floor(Math.log10((hi - lo) / 10));
  for (let e = e0; e <= e0 + 3; e += 1) for (const m of [1, 2, 5]) steps.push(m * 10 ** e);
  let i = steps.findIndex((s) => count(s) <= 6);
  if (count(steps[i]) < 3 && i > 0) i -= 1;
  const step = steps[i];
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const ticks = [];
  for (let k = Math.ceil(lo / step - 1e-9); k <= Math.floor(hi / step + 1e-9); k += 1) {
    const value = Number((k * step).toFixed(decimals));
    ticks.push({ value, label: value.toFixed(decimals) });
  }
  return ticks;
}

/**
 * 缺测断线（T-CHART-14、05 §4.4）：相邻两点间隔超过 maxGap 时断开。输入须按时间升序。
 * @template {{t: number}} P
 * @param {P[]} points
 * @returns {P[][]}
 */
export function splitSegments(points, maxGap = MAX_GAP_MS) {
  const segs = [];
  for (const p of points) {
    const cur = segs.at(-1);
    if (cur && p.t - cur.at(-1).t <= maxGap) cur.push(p);
    else segs.push([p]);
  }
  return segs;
}

/**
 * 文字纵向避让（T-CHART-15）：相互重叠的文字合成一簇，以原位置均值为中心按 gap 等距排开，并限制在 [min, max] 内。
 * 返回顺序与输入相同。
 * @template {{y: number}} L
 * @param {L[]} labels
 * @returns {L[]}
 */
export function spreadLabels(labels, gap, min, max) {
  const items = labels.map((l, i) => ({ l, i, y0: l.y })).sort((a, b) => a.y0 - b.y0);
  const clusters = items.map((it) => ({ members: [it], start: it.y0 }));
  const place = (c) => {
    const mean = c.members.reduce((s, m) => s + m.y0, 0) / c.members.length;
    const len = (c.members.length - 1) * gap;
    c.start = Math.min(Math.max(mean - len / 2, min), max - len);
  };
  let merged = true;
  while (merged) {
    merged = false;
    clusters.forEach(place);
    for (let k = 1; k < clusters.length; k += 1) {
      const prev = clusters[k - 1];
      if (clusters[k].start < prev.start + prev.members.length * gap - 1e-9) {
        prev.members.push(...clusters[k].members);
        clusters.splice(k, 1);
        merged = true;
        break;
      }
    }
  }
  const out = new Array(labels.length);
  for (const c of clusters) c.members.forEach((m, j) => { out[m.i] = { ...m.l, y: c.start + j * gap }; });
  return out;
}

/**
 * X 轴刻度（T-CHART-06）：7 天按日、30 天按周（周一）、全部按月。
 * 标签（05 §4.1）：7 天 / 30 天首个与跨月首个写"月/日"，其余只写日；全部写"N月"。
 * @param {{from: string, to: string, span: '7d'|'30d'|'all'}} p   日期键 YYYY-MM-DD
 */
export function xTicks({ from, to, span }) {
  if (span === '7d' || span === '30d') {
    const n = calendarDaysBetween(`${from}T12:00:00`, `${to}T12:00:00`) + 1;
    const keys = [];
    for (let i = 0; i < n; i += 1) {
      const key = shiftDateKey(from, i);
      if (span === '7d' || weekdayOf(key) === 1) keys.push(key);
    }
    return dayLabels(keys);
  }
  // all：按月，每月 1 日
  const ticks = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    ticks.push({ key: `${y}-${String(m).padStart(2, '0')}-01`, label: `${m}月` });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return ticks;
}

function dayLabels(keys) {
  return keys.map((key, i) => {
    const [, m, d] = key.split('-').map(Number);
    const sameMonth = i > 0 && keys[i - 1].slice(5, 7) === key.slice(5, 7);
    return { key, label: sameMonth ? String(d) : `${m}/${d}` };
  });
}

function weekdayOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * 体重较近 N 天最低值变化（FR-TREND-04；与 AR-WT 同规则）。
 * 窗口 [D−N, D] 内、测量时间早于 now 的有体重记录；delta = 最新一条体重 − 窗口最低。
 * 窗口无记录 → delta 为 null（无历史可比）。
 * @param {object[]} records
 * @param {number} days
 * @param {number} currentWeight  当前（最新一条）体重
 * @param {string} nowIso         当前（最新一条）测量时间
 */
export function weightChange(records, days, nowIso, currentWeight) {
  const nowMs = Date.parse(nowIso);
  const today = localDateKey(nowIso);
  const from = shiftDateKey(today, -days);
  const inWindow = records.filter((r) => {
    if (r.weight == null) return false;
    const t = Date.parse(r.measuredAt);
    if (t >= nowMs) return false;
    const k = localDateKey(r.measuredAt);
    return k >= from && k <= today;
  });
  if (inWindow.length === 0) return { min: null, delta: null };
  const min = Math.min(...inWindow.map((r) => r.weight));
  const delta = currentWeight == null ? null : Math.round((currentWeight - min) * 10) / 10;
  return { min, delta };
}

/**
 * 体重图下方两行（FR-TREND-04、T-CHART-17）：3 天与 wt.gain3d、7 天与 wt.gain7d 比较（与 AR-WT-01/02 一致）。
 * @param {object[]} records  全部记录（基准不受所选时间范围限制）
 * @param {{measuredAt: string, weight: number}} latest  最新一条有体重的记录
 * @param {object} t  当前阈值
 * @returns {{label: string, delta: number|null, over: boolean}[]}
 */
export function weightChangeLines(records, latest, t) {
  return [
    { label: '较近 3 天最低值', days: 3, key: 'wt.gain3d' },
    { label: '较近 7 天最低值', days: 7, key: 'wt.gain7d' },
  ].map(({ label, days, key }) => {
    const { delta } = weightChange(records, days, latest.measuredAt, latest.weight);
    return { label, delta, over: delta != null && delta >= t[key] };
  });
}
