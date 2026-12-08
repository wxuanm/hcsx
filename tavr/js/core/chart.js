// 趋势图几何与体重变化（05 §4、FR-TREND-01~04）。纯函数，不产生 HTML 字符串（SEC-05 由 ui 层生成 SVG）。
import { localDateKey, shiftDateKey, calendarDaysBetween } from './dates.js';

const PAD_RATIO = 0.1;

/**
 * 计算一张折线图的几何（T-CHART-01~08）。
 * @param {{points: {t: number, value: number, measuredAt: string}[], refLow, refHigh, width, height, flagAbove?: number, flagBelow?: number}} p
 *   flagAbove/flagBelow：超出提示范围的判定线（默认取 refHigh/refLow 之外的判定由调用方传入；缺省时以参考范围为界）
 */
export function chartGeometry({ points, refLow, refHigh, width, height, flagAbove = refHigh, flagBelow = refLow }) {
  const legend = { reference: '参考范围（当前设置）', flag: '▲ 超出提示范围' };
  if (!points || points.length === 0) {
    return { empty: true, points: [], legend, yMin: refLow, yMax: refHigh };
  }

  // Y 轴：参考范围与数据的并集，上下各留 10%（T-CHART-01）
  const values = points.map((p) => p.value);
  const lo = Math.min(refLow, ...values);
  const hi = Math.max(refHigh, ...values);
  const span = hi - lo || 1;
  const yMin = lo - span * PAD_RATIO;
  const yMax = hi + span * PAD_RATIO;

  // X 轴：按实际时间线性映射（T-CHART-02）
  const tMin = Math.min(...points.map((p) => p.t));
  const tMax = Math.max(...points.map((p) => p.t));
  const tSpan = tMax - tMin || 1;

  const toX = (t) => ((t - tMin) / tSpan) * width;
  const toY = (v) => height - ((v - yMin) / (yMax - yMin)) * height;

  return {
    empty: false,
    yMin,
    yMax,
    refBand: { y1: toY(refHigh), y2: toY(refLow) },
    legend,
    points: points.map((p) => {
      // 每个点可带自己的判定线（例如血压的舒张压点用舒张压阈值）；缺省时用图级判定线
      const hi = p.flagAbove ?? flagAbove;
      const lo = p.flagBelow ?? flagBelow;
      const flag = p.value > hi || p.value < lo;
      return {
        x: toX(p.t),
        y: toY(p.value),
        value: p.value,
        measuredAt: p.measuredAt,
        flag,
        // 形状 + 颜色同时区分（FR-TREND-02、NFR-03）
        shape: flag ? 'triangle' : 'circle',
      };
    }),
  };
}

/**
 * X 轴刻度（T-CHART-06）：7 天按日、30 天按周（周一）、全部按月。
 * @param {{from: string, to: string, span: '7d'|'30d'|'all'}} p   日期键 YYYY-MM-DD
 */
export function xTicks({ from, to, span }) {
  if (span === '7d') {
    const n = calendarDaysBetween(`${from}T12:00:00`, `${to}T12:00:00`) + 1;
    return Array.from({ length: n }, (_, i) => {
      const key = shiftDateKey(from, i);
      return { key, label: key.slice(5) };
    });
  }
  if (span === '30d') {
    const ticks = [];
    const n = calendarDaysBetween(`${from}T12:00:00`, `${to}T12:00:00`) + 1;
    for (let i = 0; i < n; i += 1) {
      const key = shiftDateKey(from, i);
      if (weekdayOf(key) === 1) ticks.push({ key, label: key.slice(5) });
    }
    return ticks;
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
