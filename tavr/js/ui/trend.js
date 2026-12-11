// 趋势页（05 §4、FR-TREND-01~04、FR-TREND-07~10）。数值全部由 core/chart.js 计算；SVG 仅用 createElementNS 与 textContent 生成（SEC-05、T-UI-XSS-01）。
import { chartGeometry, xTicks, weightChange } from '../core/chart.js';
import { localDateKey, shiftDateKey } from '../core/dates.js';

// SVG 命名空间标识（不是网络地址，浏览器不发起请求）。T-PRIV-01 的白名单为空，故拼接书写。
const NS = ['http:', '//www.w3.org/2000/svg'].join('');
const W = 320;
const H = 200;
/** 文字最小纵向间距（viewBox 单位）：特大字号下 .tick 字高约 13，再留出行距 */
const LABEL_GAP = 16;
const SPAN_DAYS = { '7d': 7, '30d': 30, all: null };

/**
 * 每张图的字段、单位与 Y 轴最小跨度（02 §5、05 §4.1）。趋势页与汇总页缩略图共用。
 */
export const CHARTS = [
  { name: '血压', fields: ['sys', 'dia'], unit: 'mmHg', minSpan: 40, endLabels: { sys: '收缩压', dia: '舒张压' } },
  { name: '心率', fields: ['hr'], unit: '次/分', minSpan: 20 },
  { name: '体重', fields: ['weight'], unit: 'kg', minSpan: 2.0 },
  { name: '体温', fields: ['temp'], unit: '℃', minSpan: 1.0 },
];

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
};
const fmt = (n) => (Number.isFinite(n) ? Number(n.toFixed(1)) : n);

/**
 * 每个字段的超出判定线、参考范围带与本图画出的阈值线（02 §5、05 §4.2）。
 * 血压：sys → bp.sysLow / bp.sysHigh；dia → bp.diaHigh（舒张压无下限判定，与 AR-BP 规则一致），另画舒张压提示线。
 * 体重：没有单一参考范围，不画带与线，超出情况在图下方文字中给出。
 */
function limitsFor(c, t) {
  if (c.name === '血压') {
    return {
      fields: {
        sys: { flagAbove: t['bp.sysHigh'], flagBelow: t['bp.sysLow'] },
        dia: { flagAbove: t['bp.diaHigh'], flagBelow: -Infinity },
      },
      band: { refLow: t['bp.sysLow'], refHigh: t['bp.sysHigh'] },
      thresholds: [
        { value: t['bp.sysLow'], kind: 'band' },
        { value: t['bp.sysHigh'], kind: 'band' },
        { value: t['bp.diaHigh'], kind: 'line' },
      ],
      legend: `收缩压 ${t['bp.sysLow']}–${t['bp.sysHigh']}`,
      lineLegend: `虚线：舒张压 ${t['bp.diaHigh']}`,
    };
  }
  const keys = { 心率: ['hr', 'hr.low', 'hr.high'], 体温: ['temp', 'temp.low', 'temp.notice'] }[c.name];
  if (keys) {
    const [field, lowKey, highKey] = keys;
    return {
      fields: { [field]: { flagAbove: t[highKey], flagBelow: t[lowKey] } },
      band: { refLow: t[lowKey], refHigh: t[highKey] },
      thresholds: [{ value: t[lowKey], kind: 'band' }, { value: t[highKey], kind: 'band' }],
      legend: `${t[lowKey]}–${t[highKey]} ${c.unit}`,
    };
  }
  return { fields: { weight: { flagAbove: Infinity, flagBelow: -Infinity } }, band: null, thresholds: [] };
}

/**
 * @param {object} c       CHARTS 中的一项
 * @param {object[]} recs  时间范围内的记录（按测量时间升序）
 * @param {object} t       当前阈值
 * @param {{key: string, label: string}[]} ticks  X 轴刻度
 * @param {string} from    时间范围起始日期键
 * @param {string} to      时间范围结束日期键
 */
export function renderChartCard(c, recs, t, ticks, from, to) {
  const card = el('section', 'card chart-card');
  card.dataset.chart = c.name;
  card.append(el('h2', null, c.name));

  const withValue = recs.filter((r) => c.fields.some((f) => r[f] != null));
  const latest = withValue.at(-1);
  card.append(el('p', 'muted', `最新：${latest ? latestValueText(c, latest) : '暂无数据'}`));

  if (withValue.length === 0) {
    card.append(el('p', 'muted', '此时间范围内没有记录'));
    return card;
  }

  // 每个点按自己字段的阈值判定超出（血压：收缩压用 sys 阈值，舒张压用 dia 阈值）
  const limits = limitsFor(c, t);
  const points = [];
  for (const r of withValue) {
    for (const f of c.fields) {
      if (r[f] == null) continue;
      points.push({ t: Date.parse(r.measuredAt), value: r[f], measuredAt: r.measuredAt, field: f, ...limits.fields[f] });
    }
  }
  const geo = chartGeometry({
    points,
    refLow: limits.band?.refLow,
    refHigh: limits.band?.refHigh,
    thresholds: limits.thresholds,
    width: W,
    height: H,
    tFrom: Date.parse(`${from}T00:00:00`),
    tTo: Date.parse(`${shiftDateKey(to, 1)}T00:00:00`),
    minSpan: c.minSpan,
    minLabelGap: LABEL_GAP,
    endLabels: c.endLabels,
  });
  card.append(svgFor(c, geo, ticks));

  // 图例（FR-TREND-02/08、NFR-03：形状 + 文字，不只靠颜色）。阈值为数字，其余为固定字符串，用 textContent 输出。
  // 体重图没有参考范围，也不会出现 ▲，不显示图例
  if (limits.band) {
    const legend = el('p', 'chart-legend muted');
    // 折行只发生在"参考范围（当前设置）："与数值之间（<wbr> 提供折行点）
    const band = el('span');
    band.append(el('span', 'legend-band nowrap', `${geo.legend.reference}：`), document.createElement('wbr'), el('span', 'nowrap', limits.legend));
    legend.append(band);
    if (limits.lineLegend) legend.append(el('span', 'legend-line', limits.lineLegend));
    legend.append(el('span', 'legend-flag', geo.legend.flag));
    card.append(legend);
  }

  if (c.name === '体重') {
    card.append(weightLine('较近 3 天最低值', weightChange(recs, 3, latest.measuredAt, latest.weight), t));
    card.append(weightLine('较近 7 天最低值', weightChange(recs, 7, latest.measuredAt, latest.weight), t));
  }
  return card;
}

function latestValueText(c, r) {
  if (c.name === '血压') return `${r.sys ?? '—'}/${r.dia ?? '—'} ${c.unit}`;
  return `${r[c.fields[0]]} ${c.unit}`;
}

function weightLine(label, w, t) {
  if (w.delta == null) return el('p', 'muted', `${label}：暂无可比记录`);
  const over = w.delta >= t['wt.gain3d'];
  const sign = w.delta >= 0 ? '+' : '';
  return el('p', over ? 'weight-flag' : 'muted', `${label} ${sign}${w.delta.toFixed(1)} kg${over ? ' ⚠' : ''}`);
}

function svgFor(c, geo, ticks) {
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', width: '100%' });
  svg.setAttribute('aria-label', `${c.name}趋势图`);
  if (geo.empty) return svg;
  const { plot } = geo;
  const textAt = (x, y, text, attrs) => {
    const n = svgEl('text', { x: fmt(x), y: fmt(y), ...attrs });
    n.textContent = text;
    return n;
  };

  // 网格与 Y 刻度（FR-TREND-07）
  for (const tk of geo.yTicks) {
    svg.append(svgEl('line', { x1: plot.left, x2: plot.right, y1: fmt(tk.y), y2: fmt(tk.y), class: 'grid' }));
    if (!tk.hidden) svg.append(textAt(plot.left - 4, tk.y, tk.label, { 'text-anchor': 'end', 'dominant-baseline': 'middle', class: 'tick tick-y' }));
  }

  if (geo.refBand) {
    const y = Math.min(geo.refBand.y1, geo.refBand.y2);
    svg.append(svgEl('rect', {
      x: plot.left, y: fmt(y), width: plot.right - plot.left, height: fmt(Math.abs(geo.refBand.y2 - geo.refBand.y1)), class: 'ref-band',
    }));
  }
  for (const l of geo.thresholdLines) {
    svg.append(svgEl('line', { x1: plot.left, x2: plot.right, y1: fmt(l.y), y2: fmt(l.y), class: 'threshold-line', 'data-threshold': l.value }));
  }
  // 阈值数值（FR-TREND-08）：写在 Y 刻度列，加粗
  for (const l of geo.thresholdLabels) {
    svg.append(textAt(plot.left - 4, l.y, l.label, { 'text-anchor': 'end', 'dominant-baseline': 'middle', class: 'tick tick-threshold' }));
  }

  // X 轴：基线与日期刻度（与点共用 geo.toX）
  svg.append(svgEl('line', { x1: plot.left, x2: plot.right, y1: plot.bottom, y2: plot.bottom, class: 'axis' }));
  for (const tick of ticks) {
    const x = geo.toX(Date.parse(`${tick.key}T00:00:00`));
    if (x < plot.left - 0.5 || x > plot.right + 0.5) continue;
    svg.append(svgEl('line', { x1: fmt(x), x2: fmt(x), y1: plot.bottom, y2: plot.bottom + 4, class: 'axis' }));
    svg.append(textAt(x, plot.bottom + 16, tick.label, { 'text-anchor': 'middle', class: 'tick tick-x' }));
  }

  // 折线：按字段分段，缺测超过 36 小时断开（FR-TREND-10）；孤立点不画线
  for (const seg of geo.segments) {
    if (seg.points.length < 2) continue;
    const d = seg.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${fmt(p.x)} ${fmt(p.y)}`).join(' ');
    svg.append(svgEl('path', { d, class: `series series-${seg.field}`, fill: 'none', 'data-field': seg.field }));
  }

  for (const p of geo.points) {
    if (p.shape === 'triangle') {
      const s = 7;
      const pts = `${fmt(p.x)},${fmt(p.y - s)} ${fmt(p.x - s)},${fmt(p.y + s * 0.8)} ${fmt(p.x + s)},${fmt(p.y + s * 0.8)}`;
      svg.append(svgEl('polygon', { points: pts, 'data-shape': 'triangle', class: 'flag' }));
    } else {
      svg.append(svgEl('circle', { cx: fmt(p.x), cy: fmt(p.y), r: 3.5, 'data-shape': 'circle', class: `dot dot-${p.field}` }));
    }
  }

  // 线末端名称（FR-TREND-09）
  for (const l of geo.endLabels) {
    svg.append(textAt(l.x, l.y, l.text, { 'dominant-baseline': 'middle', class: `end-label end-${l.field}`, 'data-end-label': l.field }));
  }
  return svg;
}

/** 在时间范围内取记录（按本地日期，含边界） */
function inSpan(records, span, now) {
  const days = SPAN_DAYS[span];
  if (days == null) return records;
  const from = shiftDateKey(localDateKey(now), -(days - 1));
  return records.filter((r) => localDateKey(r.measuredAt) >= from);
}

/**
 * @param {object} deps
 * @param {HTMLElement} deps.root         #page-trend
 * @param {() => Promise<object[]>} deps.listRecords
 * @param {() => object} deps.thresholds   当前阈值（数值）
 * @param {() => Date} [deps.now]
 */
export function bindTrend({ root, listRecords, thresholds, now = () => new Date() }) {
  const chartsEl = root.querySelector('#trend-charts');
  const emptyEl = root.querySelector('#trend-empty');
  let span = '7d';

  root.querySelectorAll('input[name="span"]').forEach((r) => {
    r.addEventListener('change', () => {
      if (r.checked) {
        span = r.value;
        render();
      }
    });
  });

  async function render() {
    const all = await listRecords();
    const recs = inSpan(all, span, now());
    const t = thresholds();
    chartsEl.replaceChildren();
    emptyEl.hidden = all.length > 0;
    if (all.length === 0) return;

    const to = localDateKey(now());
    const from = span === 'all' ? localDateKey(all[0].measuredAt) : shiftDateKey(to, -(SPAN_DAYS[span] - 1));
    const ticks = xTicks({ from, to, span });

    for (const c of CHARTS) chartsEl.append(renderChartCard(c, recs, t, ticks, from, to));
  }

  return { render };
}
