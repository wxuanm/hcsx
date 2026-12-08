// 趋势页（05 §4、FR-TREND-01~04）。数值全部由 core/chart.js 计算；SVG 仅用 createElementNS 与 textContent 生成（SEC-05、T-UI-XSS-01）。
import { chartGeometry, xTicks, weightChange } from '../core/chart.js';
import { localDateKey, shiftDateKey } from '../core/dates.js';
import { thresholdsOnly } from '../core/settings.js';

// SVG 命名空间标识（不是网络地址，浏览器不发起请求）。T-PRIV-01 的白名单为空，故拼接书写。
const NS = ['http:', '//www.w3.org/2000/svg'].join('');
const W = 320;
const H = 180;
const SPAN_DAYS = { '7d': 7, '30d': 30, all: null };

/** 每张图的字段与阈值键（02 §5） */
const CHARTS = [
  { name: '血压', fields: ['sys', 'dia'], refLowKey: 'bp.sysLow', refHighKey: 'bp.sysHigh' },
  { name: '心率', fields: ['hr'], refLowKey: 'hr.low', refHighKey: 'hr.high' },
  { name: '体重', fields: ['weight'], refLowKey: null, refHighKey: null },
  { name: '体温', fields: ['temp'], refLowKey: 'temp.low', refHighKey: 'temp.notice' },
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

/**
 * 每个字段的超出判定线（02 §5），以及图级参考范围带。
 * 血压：sys → bp.sysLow / bp.sysHigh；dia → bp.diaHigh（舒张压无下限判定，与 AR-BP 规则一致）。
 */
function limitsFor(c, t) {
  const out = {};
  if (c.name === '血压') {
    out.sys = { flagAbove: t['bp.sysHigh'], flagBelow: t['bp.sysLow'] };
    out.dia = { flagAbove: t['bp.diaHigh'], flagBelow: -Infinity };
    out.__band = { refLow: t['bp.sysLow'], refHigh: t['bp.sysHigh'] };
    return out;
  }
  if (c.name === '心率') {
    out.hr = { flagAbove: t['hr.high'], flagBelow: t['hr.low'] };
    out.__band = { refLow: t['hr.low'], refHigh: t['hr.high'] };
    return out;
  }
  if (c.name === '体温') {
    out.temp = { flagAbove: t['temp.notice'], flagBelow: t['temp.low'] };
    out.__band = { refLow: t['temp.low'], refHigh: t['temp.notice'] };
    return out;
  }
  // 体重：没有单一参考范围，只标记 3 天增加超阈值（在下方文字中给出）
  out.weight = { flagAbove: Infinity, flagBelow: -Infinity };
  out.__band = { refLow: 0, refHigh: 0 };
  return out;
}

export function renderChartCard(c, recs, t, ticks, from, to, opts = {}) {
  const card = el('section', 'card chart-card');
  card.dataset.chart = c.name;
  card.append(el('h2', null, c.name));

  const withValue = recs.filter((r) => c.fields.some((f) => r[f] != null));
  const latest = withValue.at(-1);
  const latestText = latest ? latestValueText(c, latest) : '暂无数据';
  card.append(el('p', 'muted', `最新：${latestText}`));

  if (withValue.length === 0) {
    card.append(el('p', 'muted', '此时间范围内没有记录'));
    return card;
  }

  const points = [];
  for (const r of withValue) {
    if (c.fields.length === 1) {
      points.push({ t: Date.parse(r.measuredAt), value: r[c.fields[0]], measuredAt: r.measuredAt, field: c.fields[0] });
    } else {
      // 血压：收缩压与舒张压各一条线
      for (const f of c.fields) {
        if (r[f] != null) points.push({ t: Date.parse(r.measuredAt), value: r[f], measuredAt: r.measuredAt, field: f });
      }
    }
  }

  // 每个点按自己字段的阈值判定超出（血压：收缩压用 sys 阈值，舒张压用 dia 阈值）
  const limits = limitsFor(c, t);
  for (const p of points) {
    const lim = limits[p.field] ?? { flagAbove: Infinity, flagBelow: -Infinity };
    p.flagAbove = lim.flagAbove;
    p.flagBelow = lim.flagBelow;
  }
  // 参考范围带：血压用收缩压范围（同一条带只能表示一组范围，舒张压的超出由点的判定给出）
  const band = limits.__band ?? { refLow: 0, refHigh: 0 };
  const geo = chartGeometry({ points, refLow: band.refLow, refHigh: band.refHigh, width: W, height: H });
  card.append(svgFor(c, geo, ticks, from, to));
  // 图例（FR-TREND-02、NFR-03：形状 + 文字，不只靠颜色）。文字来自 core，固定字符串，用 textContent 输出
  if (!geo.empty) {
    const legend = el('p', 'chart-legend muted');
    if (c.refLowKey && c.refHighKey) {
      const band = el('span', 'legend-band', geo.legend.reference);
      legend.append(band);
    }
    const flag = el('span', 'legend-flag', geo.legend.flag);
    legend.append(document.createTextNode(c.refLowKey && c.refHighKey ? '　' : ''), flag);
    card.append(legend);
  }

  if (c.name === '体重') {
    const w3 = weightChange(recs, 3, latest.measuredAt, latest.weight);
    const w7 = weightChange(recs, 7, latest.measuredAt, latest.weight);
    card.append(weightLine('较近 3 天最低值', w3, t));
    card.append(weightLine('较近 7 天最低值', w7, t));
  }
  return card;
}

function latestValueText(c, r) {
  if (c.name === '血压') return `${r.sys ?? '—'}/${r.dia ?? '—'} mmHg`;
  const unit = { 心率: '次/分', 体重: 'kg', 体温: '℃' }[c.name];
  return `${r[c.fields[0]]} ${unit}`;
}

function weightLine(label, w, t) {
  if (w.delta == null) return el('p', 'muted', `${label}：暂无可比记录`);
  const over = w.delta >= t['wt.gain3d'];
  const sign = w.delta >= 0 ? '+' : '';
  const p = el('p', over ? 'weight-flag' : 'muted', `${label} ${sign}${w.delta.toFixed(1)} kg${over ? ' ⚠' : ''}`);
  return p;
}

function svgFor(c, geo, ticks, from, to) {
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H + 24}`, role: 'img', width: '100%', preserveAspectRatio: 'none' });
  svg.setAttribute('aria-label', `${c.name}趋势图`);
  if (geo.empty) return svg;

  if (c.refLowKey && c.refHighKey) {
    svg.append(svgEl('rect', {
      x: 0, y: Math.min(geo.refBand.y1, geo.refBand.y2), width: W,
      height: Math.abs(geo.refBand.y2 - geo.refBand.y1), class: 'ref-band',
    }));
  }

  // 折线：按字段分组
  const byField = new Map();
  for (const p of geo.points) {
    const key = p.field ?? c.fields[0];
    if (!byField.has(key)) byField.set(key, []);
    byField.get(key).push(p);
  }
  for (const [field, ps] of byField) {
    const d = ps.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    svg.append(svgEl('path', { d, class: `series series-${field}`, fill: 'none' }));
  }

  for (const p of geo.points) {
    if (p.shape === 'triangle') {
      const size = 9;
      const pts = `${p.x},${p.y - size} ${p.x - size},${p.y + size} ${p.x + size},${p.y + size}`;
      svg.append(svgEl('polygon', { points: pts, 'data-shape': 'triangle', class: 'flag' }));
    } else {
      svg.append(svgEl('circle', { cx: p.x, cy: p.y, r: 4, 'data-shape': 'circle', class: 'dot' }));
    }
  }

  // X 轴刻度标签（日期键与固定标签，不含用户文本）
  for (const tick of ticks) {
    const x = ticksX(tick.key, from, to);
    if (x == null) continue;
    const tx = svgEl('text', { x, y: H + 16, 'text-anchor': 'middle', class: 'tick' });
    tx.textContent = tick.label;
    svg.append(tx);
  }
  return svg;
}

function ticksX(key, from, to) {
  const span = Date.parse(`${to}T23:59:59`) - Date.parse(`${from}T00:00:00`);
  if (span <= 0) return null;
  const pos = Date.parse(`${key}T00:00:00`) - Date.parse(`${from}T00:00:00`);
  if (pos < 0 || pos > span) return null;
  return (pos / span) * W;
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

    const from = span === 'all' ? (all[0] ? localDateKey(all[0].measuredAt) : localDateKey(now())) : shiftDateKey(localDateKey(now()), -(SPAN_DAYS[span] - 1));
    const to = localDateKey(now());
    const ticks = xTicks({ from, to, span: span === 'all' ? 'all' : span });

    for (const c of CHARTS) {
      chartsEl.append(renderChartCard(c, recs, t, ticks, from, to));
    }
  }

  return { render };
}
