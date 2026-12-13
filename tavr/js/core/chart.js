// 趋势图几何与体重变化（05 §4、FR-TREND-01~04、FR-TREND-07~13、FR-TREND-15）。纯函数，不产生 HTML 字符串（SEC-05 由 ui 层生成 SVG）。
import { localDateKey, shiftDateKey, calendarDaysBetween } from './dates.js';

const PAD_RATIO = 0.1;
/** 缺测断线的间隔上限（05 §4.4、ADR-024）：超过 36 小时断开，等于不断开 */
export const MAX_GAP_MS = 36 * 3600 * 1000;
const DEFAULT_LABEL_GAP = 14;
/** 默认根字号（大档 20px，FR-SET-04）；刻度字号 0.7rem，名称字号 0.7rem */
const DEFAULT_ROOT_PX = 20;

/**
 * 绘图区边距（05 §4.8、T-CHART-25）：由根字号线性推算，四张图相同（T-CHART-16）。
 * 左 = 2.4 × 刻度字号（容纳 `100`、`37.3`）；右 = 3.4 × 名称字号（容纳"收缩压"）；底 = 1.6 × 刻度字号。
 * @param {number} rootPx  当前根字号（px）
 */
export function marginsFor(rootPx = DEFAULT_ROOT_PX) {
  const tick = 0.7 * rootPx;
  return {
    left: round1(2.4 * tick),
    right: round1(3.4 * tick),
    top: round1(0.5 * tick),
    bottom: round1(1.6 * tick),
  };
}
const round1 = (n) => Math.round(n * 10) / 10;
/** 大档默认边距（与 marginsFor(20) 相同），测试与文档引用 */
export const PLOT = marginsFor(DEFAULT_ROOT_PX);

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
  rootPx = DEFAULT_ROOT_PX, flagAbove = refHigh, flagBelow = refLow,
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
      field: p.field, t: p.t, value: p.value, measuredAt: p.measuredAt, period: p.period, step: p.step, rid: p.rid,
      n: 1, min: p.value, max: p.value, high: dir === 'high', low: dir === 'low',
    };
  });

  const m = marginsFor(rootPx);
  const plot = { left: m.left, right: width - m.right, top: m.top, bottom: height - m.bottom };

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
    const out = { x, y: toY(it.value), value: it.value, measuredAt: it.measuredAt, t: it.t };
    if (it.field) out.field = it.field;
    if (it.period) out.period = it.period;
    if (it.rid) out.rid = it.rid;
    if (it.flag != null) out.flag = it.flag;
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

/**
 * 日期标签隔显（T-CHART-26、05 §4.8）：标签宽度大于相邻间距时，只显示第 1、3、5… 个（首个总显示）。
 * @param {number[]} xs  各刻度的 x 坐标（升序）
 * @param {number} labelWidth  单个标签的宽度（同一单位）
 * @returns {boolean[]}  每个刻度是否显示文字；刻度短线仍全部画出
 */
export function thinLabels(xs, labelWidth) {
  if (xs.length === 0) return [];
  let minGap = Infinity;
  for (let i = 1; i < xs.length; i += 1) minGap = Math.min(minGap, xs[i] - xs[i - 1]);
  if (xs.length === 1 || minGap >= labelWidth) return xs.map(() => true);
  return xs.map((_, i) => i % 2 === 0);
}

/**
 * 点击选中（T-CHART-27、05 §4.9）：返回横向距离最近的时间点（不聚合为一次测量，聚合为一个时间段）。
 * 同一时间的多个字段（血压收缩压与舒张压）作为一个时间点返回。等距时取较晚的一个。绘图区外返回 null。
 * @param {ReturnType<typeof chartGeometry>} g
 * @param {number} x  点击位置（与 g 相同坐标系）
 * @returns {{x: number, t: number, items: object[]} | null}
 */
export function nearestSlot(g, x) {
  if (!g || g.empty || !g.points || g.points.length === 0) return null;
  if (x < g.plot.left || x > g.plot.right) return null;
  // 先按位置聚成"时间点"：同一 x（同一时间或同一时间段）为一个点
  const slots = new Map();
  for (const p of g.points) {
    const key = p.x.toFixed(3);
    if (!slots.has(key)) slots.set(key, { x: p.x, t: p.t, items: [] });
    slots.get(key).items.push(p);
  }
  // 距离相等（含浮点误差）时取较晚的（x 更大）。用容差比较，避免 1e-13 级的浮点差决定结果
  const EPS = 1e-6;
  let best = null;
  for (const s of slots.values()) {
    const d = Math.abs(s.x - x);
    if (best === null || d < best.d - EPS || (Math.abs(d - best.d) <= EPS && s.x > best.s.x)) best = { s, d };
  }
  return { x: best.s.x, t: best.s.t, items: best.s.items };
}

/** 手术日 x 坐标（T-CHART-29、05 §4.10）：该日 12:00；不在范围内或未设置 → null（范围起止日含在内） */
export function surgeryX({ surgeryDate, from, to, toX }) {
  if (!surgeryDate) return null;
  if (surgeryDate < from || surgeryDate > to) return null;
  return toX(Date.parse(`${surgeryDate}T12:00:00`));
}

/**
 * 选中信息文字（T-CHART-28、05 §4.9）：
 * - 不聚合：`12月7日 08:15 早上 · 血压 132/78 mmHg`，超出时末尾加 ` ▲ 超出提示范围`；
 * - 按日：`12月7日 · 3 次 · 平均 128/80 · 最高 146/92 · 最低 118/74 mmHg`；
 * - 按周：`11月30日–12月6日 · …`。
 * 只使用数字与固定中文标签（SEC-05）。
 * @param {object} p
 * @param {{items: object[]} | null} p.slot  nearestSlot 的结果
 * @param {string} p.name  指标名（血压、心率…）
 * @param {string} p.unit
 * @param {number} p.decimals
 * @param {'none'|'day'|'week'} p.aggregate
 * @returns {string}  无选中时为空字符串
 */
export function selectionText({ slot, name, unit, decimals, aggregate }) {
  if (!slot) return '';
  const f = (v) => (Number.isFinite(v) ? v.toFixed(decimals) : '—');
  const PERIOD = { morning: '早上', noon: '中午', evening: '晚上' };
  if (aggregate === 'none') {
    const it = slot.items[0];
    const when = it.measuredAt;
    const [, mo, da] = when.slice(0, 10).split('-').map(Number);
    const hhmm = when.slice(11, 16);
    const period = it.period ? PERIOD[it.period] : '';
    const head = `${mo}月${da}日 ${hhmm}${period ? ` ${period}` : ''}`;
    const isBP = slot.items.some((i) => i.field === 'dia');
    const value = isBP
      ? `${f(slot.items.find((i) => i.field === 'sys').value)}/${f(slot.items.find((i) => i.field === 'dia').value)} ${unit}`
      : `${f(it.value)} ${unit}`;
    const over = slot.items.some((i) => i.flag) ? ' ▲ 超出提示范围' : '';
    return `${head} · ${name} ${value}${over}`;
  }
  // 聚合：一个时间段（一天或一周），血压两个字段分别汇总
  const it0 = slot.items[0];
  const dayStart = it0.key;
  const [y, m, d] = dayStart.split('-').map(Number);
  const dateText = aggregate === 'week'
    ? (() => {
      const end = new Date(Date.UTC(y, m - 1, d + 6));
      return `${m}月${d}日–${end.getUTCMonth() + 1}月${end.getUTCDate()}日`;
    })()
    : `${m}月${d}日`;
  const n = Math.max(...slot.items.map((i) => i.n));
  const parts = slot.items.length === 2 && slot.items.some((i) => i.field === 'dia')
    ? [`平均 ${f(slot.items.find((i) => i.field === 'sys').value)}/${f(slot.items.find((i) => i.field === 'dia').value)}`,
      `最高 ${f(slot.items.find((i) => i.field === 'sys').max)}/${f(slot.items.find((i) => i.field === 'dia').max)}`,
      `最低 ${f(slot.items.find((i) => i.field === 'sys').min)}/${f(slot.items.find((i) => i.field === 'dia').min)} ${unit}`]
    : [`平均 ${f(it0.value)}`, `最高 ${f(it0.max)}`, `最低 ${f(it0.min)} ${unit}`];
  return [`${dateText}`, `${n} 次`, ...parts].join(' · ');
}
