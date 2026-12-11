// 趋势图几何与体重变化（05 §4、FR-TREND-01~04、FR-TREND-07~13、FR-TREND-15）。纯函数，不产生 HTML 字符串（SEC-05 由 ui 层生成 SVG）。
import { localDateKey, shiftDateKey, calendarDaysBetween } from './dates.js';

const PAD_RATIO = 0.1;
/** 缺测断线的间隔上限（05 §4.4、ADR-024）：超过 36 小时断开，等于不断开 */
export const MAX_GAP_MS = 36 * 3600 * 1000;
/** 绘图区边距（05 §4.1）：左侧 Y 刻度列，右侧线末端名称，底部 X 日期。四张图相同（T-CHART-16） */
export const PLOT = { left: 34, right: 48, top: 10, bottom: 24 };
const DEFAULT_LABEL_GAP = 14;

/**
 * 计算一张折线图的几何（T-CHART-01~24、T-CHART-30）。
 * @param {object} p
 * @param {{t: number, value: number, measuredAt: string, field?: string, flagAbove?: number, flagBelow?: number,
 *          flag?: boolean, period?: string, step?: number|null}[]} p.points
 *   每个点可带自己的判定线 flagAbove/flagBelow（例如舒张压用舒张压阈值）；缺省时用图级判定线。
 *   flag：直接给出是否超出（体重按 AR-WT-01 判定，05 §4.11），优先于判定线。
 *   period：时段（早晚点形，05 §4.5）。step：体重提醒线在该点的值（05 §4.11）。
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
 * @param {'none'|'day'|'week'} [p.aggregate] 聚合方式（05 §4.6，由 aggregationFor 决定）
 * @param {number} [p.decimals] 聚合平均值的小数位（血压、心率 0，体重、体温 1）
 * @param {boolean} [p.periodShapes] 是否按时段区分实心 / 空心（05 §4.5，仅不聚合时生效）
 * @param {number} [p.flagAbove] 图级判定线
 * @param {number} [p.flagBelow]
 */
export function chartGeometry({
  points, refLow, refHigh, width, height, tFrom, tTo, thresholds, minSpan = 0,
  minLabelGap = DEFAULT_LABEL_GAP, endLabels, aggregate = 'none', decimals = 1, periodShapes = false,
  flagAbove = refHigh, flagBelow = refLow,
}) {
  const legend = { reference: '参考范围（当前设置）', flag: '▲ 超出提示范围' };
  const hasBand = Number.isFinite(refLow) && Number.isFinite(refHigh);
  const lines = thresholds ?? (hasBand ? [{ value: refLow, kind: 'band' }, { value: refHigh, kind: 'band' }] : []);
  if (!points || points.length === 0) {
    return { empty: true, points: [], legend, yMin: refLow, yMax: refHigh };
  }

  // 每次测量是否超出，以及超出方向（05 §4.6：高于上限画在最高端，低于下限画在最低端）
  const dirOf = (p) => {
    if (p.flag != null) return p.flag ? 'high' : null;
    if (p.value > (p.flagAbove ?? flagAbove ?? Infinity)) return 'high';
    if (p.value < (p.flagBelow ?? flagBelow ?? -Infinity)) return 'low';
    return null;
  };

  let tMinData = Infinity;
  let tMaxData = -Infinity;
  for (const p of points) {
    if (p.t < tMinData) tMinData = p.t;
    if (p.t > tMaxData) tMaxData = p.t;
  }
  const x0 = Number.isFinite(tFrom) ? tFrom : tMinData;
  const x1 = Number.isFinite(tTo) ? tTo : tMaxData;
  const aggregated = aggregate === 'day' || aggregate === 'week';

  // 先把测量归并为"项"：不聚合时一次测量一项；聚合时一个时间段、一个字段一项（T-CHART-19）
  const items = aggregated ? bucketItems(points, aggregate, x0, x1, decimals, dirOf) : points.map((p) => {
    const dir = dirOf(p);
    return {
      field: p.field, t: p.t, value: p.value, measuredAt: p.measuredAt, period: p.period, step: p.step,
      n: 1, min: p.value, max: p.value, high: dir === 'high', low: dir === 'low',
    };
  });

  const plot = { left: PLOT.left, right: width - PLOT.right, top: PLOT.top, bottom: height - PLOT.bottom };

  // Y 轴：数据（聚合时含竖线两端）、阈值线与提醒线的并集；不足最小跨度时以中点扩展；上下各留 10%（T-CHART-01/10/13/30）
  let lo = Infinity;
  let hi = -Infinity;
  const take = (v) => {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  };
  for (const it of items) {
    take(it.min);
    take(it.max);
    if (!aggregated && Number.isFinite(it.step)) take(it.step);
  }
  for (const l of lines) take(l.value);
  if (hi - lo < minSpan) {
    const mid = (lo + hi) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const span = hi - lo || 1;
  const yMin = lo - span * PAD_RATIO;
  const yMax = hi + span * PAD_RATIO;

  // X 轴：按时间范围线性映射，点与日期刻度共用同一映射（T-CHART-02/09/16）
  const plotW = plot.right - plot.left;
  const plotH = plot.bottom - plot.top;
  const toX = (t) => (x1 > x0 ? plot.left + ((t - x0) / (x1 - x0)) * plotW : plot.left + plotW / 2);
  const toY = (v) => plot.bottom - ((v - yMin) / (yMax - yMin)) * plotH;

  const ranges = [];
  const markers = [];
  const outPoints = items.map((it) => {
    const x = toX(it.t);
    // 只有 1 次测量时，▲ 就画在该点上；多次时画在竖线端点，平均点不画 ▲（05 §4.6）
    const single = it.n === 1;
    const flag = it.high || it.low;
    const out = { x, y: toY(it.value), value: it.value, measuredAt: it.measuredAt };
    if (it.field) out.field = it.field;
    if (aggregated) Object.assign(out, { key: it.key, n: it.n, min: it.min, max: it.max });
    out.flag = flag;
    // 形状 + 颜色同时区分（FR-TREND-02、NFR-03）
    out.shape = single && flag ? 'triangle' : 'circle';
    // 早晚点形（FR-TREND-11）：仅不聚合且该图区分时段时
    out.fill = !aggregated && periodShapes && it.period && it.period !== 'morning' ? 'hollow' : 'solid';
    if (!single) {
      ranges.push({ field: it.field, x, y1: toY(it.max), y2: toY(it.min) });
      if (it.high) markers.push({ field: it.field, x, y: toY(it.max), dir: 'high' });
      if (it.low) markers.push({ field: it.field, x, y: toY(it.min), dir: 'low' });
    }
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

  // 按字段分段（T-CHART-14、T-CHART-21）：不聚合按 36 小时断开；聚合按时间段是否相邻断开
  const byField = new Map();
  items.forEach((it, i) => {
    const key = it.field ?? 'value';
    if (!byField.has(key)) byField.set(key, []);
    byField.get(key).push({ t: it.t, idx: it.idx, it, out: outPoints[i] });
  });
  const segments = [];
  const stepLines = [];
  for (const [field, list] of byField) {
    list.sort((a, b) => a.t - b.t);
    const segs = aggregated ? splitByIndex(list) : splitSegments(list);
    for (const seg of segs) {
      segments.push({ field, points: seg.map((s) => s.out) });
      // 体重提醒线（05 §4.11）：从该点水平延伸到同段下一点；段末延伸 12，不超出绘图区
      if (aggregated) continue;
      seg.forEach((s, j) => {
        if (!Number.isFinite(s.it.step)) return;
        const xa = s.out.x;
        const xb = j + 1 < seg.length ? seg[j + 1].out.x : Math.min(xa + 12, plot.right);
        stepLines.push({ field, x1: xa, x2: xb, y: toY(s.it.step), value: s.it.step });
      });
    }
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
    aggregate: aggregated ? aggregate : 'none',
    yMin,
    yMax,
    plot,
    toX,
    toY,
    refBand: hasBand ? { y1: toY(refHigh), y2: toY(refLow) } : null,
    legend,
    points: outPoints,
    ranges,
    markers,
    stepLines,
    yTicks,
    thresholdLabels,
    thresholdLines,
    segments,
    endLabels: endOut,
  };
}

const DAY_MS = 86_400_000;

/**
 * 聚合方式（T-CHART-18、05 §4.6）：按时间范围的天数（含首尾）决定。
 * @param {string} from  日期键
 * @param {string} to    日期键
 * @returns {'none'|'day'|'week'}
 */
export function aggregationFor(from, to) {
  const days = calendarDaysBetween(`${from}T12:00:00`, `${to}T12:00:00`) + 1;
  if (days <= 7) return 'none';
  if (days <= 90) return 'day';
  return 'week';
}

/** 本地日期的"日序号"（自 1970-01-01 起的天数，按本地日历），用于判断时间段是否相邻 */
function dayIndex(t) {
  const d = new Date(t);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}
/** 日序号 → 本地 00:00 的时间戳与日期键 */
function dayStart(idx) {
  const u = new Date(idx * DAY_MS);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate()).getTime();
}
function dayKey(idx) {
  return new Date(idx * DAY_MS).toISOString().slice(0, 10);
}

/**
 * 按日 / 按周聚合（05 §4.6）。返回每个时间段、每个字段一项：平均值、最低、最高、次数、是否有高 / 低超出。
 * 点的位置：时间段与 [x0, x1] 交集的中点（某日即 12:00）。
 */
function bucketItems(points, mode, x0, x1, decimals, dirOf) {
  const buckets = new Map();
  for (const p of points) {
    const di = dayIndex(p.t);
    // 1970-01-01 为周四；(di + 3) % 7 = 0 对应周一
    const idx = mode === 'week' ? Math.floor((di + 3) / 7) : di;
    const field = p.field ?? 'value';
    const key = `${field}|${idx}`;
    let b = buckets.get(key);
    if (!b) {
      b = { field: p.field, idx, sum: 0, n: 0, min: Infinity, max: -Infinity, high: false, low: false, last: p };
      buckets.set(key, b);
    }
    b.sum += p.value;
    b.n += 1;
    if (p.value < b.min) b.min = p.value;
    if (p.value > b.max) b.max = p.value;
    if (p.t >= b.last.t) b.last = p;
    const dir = dirOf(p);
    if (dir === 'high') b.high = true;
    if (dir === 'low') b.low = true;
  }
  const f = 10 ** decimals;
  return [...buckets.values()].map((b) => {
    const firstDay = mode === 'week' ? b.idx * 7 - 3 : b.idx;
    const lastDay = mode === 'week' ? firstDay + 7 : firstDay + 1;
    const start = Math.max(dayStart(firstDay), x0);
    const end = Math.min(dayStart(lastDay), x1);
    return {
      field: b.field, idx: b.idx, key: dayKey(firstDay), t: (start + end) / 2,
      value: Math.round((b.sum / b.n) * f) / f, n: b.n, min: b.min, max: b.max,
      high: b.high, low: b.low, measuredAt: b.last.measuredAt,
    };
  });
}

/** 聚合后断线（T-CHART-21）：相邻两项的时间段序号不连续即断开 */
function splitByIndex(list) {
  const segs = [];
  for (const s of list) {
    const cur = segs.at(-1);
    if (cur && s.idx - cur.at(-1).idx === 1) cur.push(s);
    else segs.push([s]);
  }
  return segs;
}

/**
 * 文字摘要（T-CHART-24、05 §4.7）。次数按记录（rid）计算；"超出"按点上的判定线或 flag。
 * @param {object} p
 * @param {object[]} p.points   与 chartGeometry 相同的点，另带 rid（记录 id）
 * @param {Record<string, string>} [p.labels]  多字段时每个字段的名称（血压：收缩压、舒张压）
 * @param {string} p.unit
 * @param {number} p.decimals
 * @returns {string}  无数据时为空字符串
 */
export function trendSummary({ points, labels, unit, decimals }) {
  if (!points || points.length === 0) return '';
  const records = new Set();
  const over = new Set();
  const byField = new Map();
  for (const p of points) {
    records.add(p.rid);
    const isOver = p.flag != null
      ? p.flag
      : p.value > (p.flagAbove ?? Infinity) || p.value < (p.flagBelow ?? -Infinity);
    if (isOver) over.add(p.rid);
    const r = byField.get(p.field) ?? { min: Infinity, max: -Infinity };
    r.min = Math.min(r.min, p.value);
    r.max = Math.max(r.max, p.value);
    byField.set(p.field, r);
  }
  const fmt = (v) => v.toFixed(decimals);
  const rangeText = (r) => (r.min === r.max ? fmt(r.min) : `${fmt(r.min)}–${fmt(r.max)}`);
  const fields = labels ? Object.keys(labels).filter((f) => byField.has(f)) : [...byField.keys()];
  const parts = fields.map((f) => (labels ? `${labels[f]} ${rangeText(byField.get(f))}` : rangeText(byField.get(f))));
  parts[parts.length - 1] += ` ${unit}`;
  const overText = over.size > 0 ? `${over.size} 次超出提示范围` : '均未超出提示范围';
  return [`共 ${records.size} 次`, ...parts, overText].join(' · ');
}

/**
 * 体重提醒线与 ▲（T-CHART-30、05 §4.11、AR-WT-01）：每条有体重的记录的 3 天基准、增幅与提醒线值。
 * 按时间排序后向前扫描窗口 [D−3, D]，结果与 weightChange(records, 3, …) 相同，但不是平方级耗时（NFR-04）。
 * @param {object[]} records  全部记录
 * @param {number} gain3d     当前设置的 wt.gain3d
 * @returns {Map<string, {line: number|null, delta: number|null, flag: boolean}>}  按记录 id
 */
export function weightReminder(records, gain3d) {
  const list = records
    .filter((r) => r.weight != null)
    .map((r) => {
      const t = Date.parse(r.measuredAt);
      return { r, t, day: dayIndex(t) };
    })
    .sort((a, b) => a.t - b.t);
  const out = new Map();
  for (let i = 0; i < list.length; i += 1) {
    const cur = list[i];
    let min = Infinity;
    // 向前扫描：早于本次（t 严格更小）、本地日期 ≥ D−3
    for (let j = i - 1; j >= 0 && list[j].day >= cur.day - 3; j -= 1) {
      if (list[j].t < cur.t && list[j].r.weight < min) min = list[j].r.weight;
    }
    if (min === Infinity) {
      out.set(cur.r.id, { line: null, delta: null, flag: false });
      continue;
    }
    const delta = Math.round((cur.r.weight - min) * 10) / 10;
    out.set(cur.r.id, { line: Math.round((min + gain3d) * 10) / 10, delta, flag: delta >= gain3d });
  }
  return out;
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
 * @returns {{label: string, days: number, delta: number|null, over: boolean}[]}
 */
export function weightChangeLines(records, latest, t) {
  return [
    { label: '较近 3 天最低值', days: 3, key: 'wt.gain3d' },
    { label: '较近 7 天最低值', days: 7, key: 'wt.gain7d' },
  ].map(({ label, days, key }) => {
    const { delta } = weightChange(records, days, latest.measuredAt, latest.weight);
    return { label, days, delta, over: delta != null && delta >= t[key] };
  });
}
