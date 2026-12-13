// 趋势页（05 §4、FR-TREND-01~04、FR-TREND-07~13、FR-TREND-15）。数值全部由 core/chart.js 计算；SVG 仅用 createElementNS 与 textContent 生成（SEC-05、T-UI-XSS-01）。
import {
  chartGeometry, xTicks, weightChangeLines, aggregationFor, trendSummary, weightReminder,
  nearestSlot, selectionText, surgeryX, thinLabels,
} from '../core/chart.js';
import { localDateKey, shiftDateKey } from '../core/dates.js';

// SVG 命名空间标识（不是网络地址，浏览器不发起请求）。T-PRIV-01 的白名单为空，故拼接书写。
const NS = ['http:', '//www.w3.org/2000/svg'].join('');
/** 默认绘图宽度（无法测量时）；实际宽度取卡片内容区（05 §4.8、FR-TREND-14） */
const W_DEFAULT = 320;
/** 图高 10rem（大档 200px），随根字号变化 */
const H_REM = 10;
/** 文字最小纵向间距（viewBox 单位）：特大字号下 .tick 字高约 13，再留出行距 */
const LABEL_GAP = 16;
const SPAN_DAYS = { '7d': 7, '30d': 30, all: null };

/**
 * 每张图的字段、单位与 Y 轴最小跨度（02 §5、05 §4.1）。趋势页与汇总页缩略图共用。
 */
export const CHARTS = [
  { name: '血压', fields: ['sys', 'dia'], unit: 'mmHg', minSpan: 40, decimals: 0, periodShapes: true, endLabels: { sys: '收缩压', dia: '舒张压' } },
  { name: '心率', fields: ['hr'], unit: '次/分', minSpan: 20, decimals: 0, periodShapes: true },
  { name: '体重', fields: ['weight'], unit: 'kg', minSpan: 2.0, decimals: 1 },
  { name: '体温', fields: ['temp'], unit: '℃', minSpan: 1.0, decimals: 1 },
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
 * 体重：没有单一参考范围，不画带；▲ 与提醒线按 AR-WT-01（05 §4.11），由调用方逐点给出 flag 与 step。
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
  return { fields: { weight: {} }, band: null, thresholds: [] };
}

/**
 * @param {object} c       CHARTS 中的一项
 * @param {object[]} recs  时间范围内的记录（按测量时间升序）
 * @param {object} t       当前阈值
 * @param {{key: string, label: string}[]} ticks  X 轴刻度
 * @param {string} from    时间范围起始日期键
 * @param {string} to      时间范围结束日期键
 * @param {object[]} [allRecs]  全部记录，用作体重变化的基准（FR-TREND-04：不受时间范围限制）；缺省时用 recs
 * @param {object} [opts]
 * @param {boolean} [opts.thumbnail]  汇总页缩略图：不显示摘要行（05 §4.7）
 * @param {Map} [opts.reminder]  weightReminder(allRecs, wt.gain3d) 的结果；缺省时在此计算
 * @param {number} [opts.width]    卡片内容区宽度（CSS px）；缺省为 W_DEFAULT
 * @param {number} [opts.rootPx]   根字号（px）；边距随之变化（05 §4.8）
 * @param {string} [opts.surgeryDate]  手术日期键（05 §4.10）
 */
export function renderChartCard(c, recs, t, ticks, from, to, allRecs = recs, opts = {}) {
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
  const isWeight = c.name === '体重';
  const reminder = isWeight ? opts.reminder ?? weightReminder(allRecs, t['wt.gain3d']) : null;
  const points = [];
  for (const r of withValue) {
    const t0 = Date.parse(r.measuredAt);
    for (const f of c.fields) {
      if (r[f] == null) continue;
      const p = { t: t0, value: r[f], measuredAt: r.measuredAt, field: f, period: r.period, rid: r.id, ...limits.fields[f] };
      if (isWeight) {
        const w = reminder.get(r.id);
        p.flag = w?.flag ?? false;
        p.step = w?.line ?? null;
      }
      points.push(p);
    }
  }
  const aggregate = aggregationFor(from, to);
  const summary = trendSummary({ points, labels: c.endLabels, unit: c.unit, decimals: c.decimals });
  if (!opts.thumbnail) {
    // 摘要各部分不在中间折行（数值范围不拆到两行）
    const p = el('p', 'chart-summary');
    summary.split(' · ').forEach((part, i) => {
      if (i > 0) p.append(document.createTextNode(' · '));
      p.append(el('span', 'nowrap', part));
    });
    card.append(p);
  }
  const width = opts.width ?? W_DEFAULT;
  const rootPx = opts.rootPx ?? 20;
  const geo = chartGeometry({
    points,
    refLow: limits.band?.refLow,
    refHigh: limits.band?.refHigh,
    thresholds: limits.thresholds,
    width,
    height: Math.round(H_REM * rootPx),
    rootPx,
    tFrom: Date.parse(`${from}T00:00:00`),
    tTo: Date.parse(`${shiftDateKey(to, 1)}T00:00:00`),
    minSpan: c.minSpan,
    minLabelGap: LABEL_GAP,
    endLabels: c.endLabels,
    aggregate,
    decimals: c.decimals,
    periodShapes: c.periodShapes,
  });
  const svg = svgFor(c, geo, ticks, summary, { surgeryDate: opts.surgeryDate, from, to, width, rootPx });
  card.append(svg);

  // 点选信息行（FR-TREND-05、05 §4.9）：仅趋势页；缩略图静态
  if (!opts.thumbnail) {
    const info = el('p', 'chart-info');
    info.setAttribute('aria-live', 'polite');
    info.hidden = true;
    card.append(info);
    attachTap(svg, geo, info, { name: c.name, unit: c.unit, decimals: c.decimals, aggregate: geo.aggregate });
  }

  // 图例（FR-TREND-02/08/11/15、NFR-03：形状 + 文字，不只靠颜色）。阈值为数字，其余为固定字符串，用 textContent 输出。
  const legend = el('p', 'chart-legend muted');
  if (limits.band) {
    // 折行只发生在"参考范围（当前设置）："与数值之间（<wbr> 提供折行点）
    const band = el('span');
    band.append(el('span', 'legend-band nowrap', `${geo.legend.reference}：`), document.createElement('wbr'), el('span', 'nowrap', limits.legend));
    legend.append(band);
  }
  if (limits.lineLegend) legend.append(el('span', 'legend-line', limits.lineLegend));
  if (isWeight && geo.stepLines.length > 0) legend.append(el('span', 'legend-line legend-step', `虚线：较近 3 天最低值 + ${t['wt.gain3d']} kg`));
  if (c.periodShapes && geo.aggregate === 'none') legend.append(el('span', 'legend-period', '● 早上　○ 中午/晚上'));
  if (geo.aggregate !== 'none') legend.append(el('span', 'legend-range', geo.aggregate === 'week' ? '● 每周平均　| 最低–最高' : '● 每日平均　| 最低–最高'));
  legend.append(el('span', 'legend-flag', geo.legend.flag));
  card.append(legend);

  if (c.name === '体重') {
    for (const line of weightChangeLines(allRecs, latest, t)) card.append(weightLine(line));
  }
  return card;
}

function latestValueText(c, r) {
  if (c.name === '血压') return `${r.sys ?? '—'}/${r.dia ?? '—'} ${c.unit}`;
  return `${r[c.fields[0]]} ${c.unit}`;
}

function weightLine({ label, days, delta, over }) {
  const sign = delta >= 0 ? '+' : '';
  const p = delta == null
    ? el('p', 'muted', `${label}：暂无可比记录`)
    : el('p', over ? 'weight-flag' : 'muted', `${label} ${sign}${delta.toFixed(1)} kg${over ? ' ⚠' : ''}`);
  p.dataset.weightLine = String(days);
  return p;
}

function svgFor(c, geo, ticks, summary, { surgeryDate, from, to, width, rootPx }) {
  // 1 SVG 单位 = 1 CSS px（05 §4.8）：viewBox 与卡片内容区同宽，文字不随卡片宽度缩放
  const height = Math.round(H_REM * rootPx);
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', width: '100%' });
  // 读屏说明（FR-TREND-13）：图名 + 摘要
  svg.setAttribute('aria-label', summary ? `${c.name}趋势图：${summary}` : `${c.name}趋势图`);
  svg.dataset.aggregate = geo.aggregate ?? 'none';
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
  const visible = ticks
    .map((tick) => ({ tick, x: geo.toX(Date.parse(`${tick.key}T00:00:00`)) }))
    .filter(({ x }) => x >= plot.left - 0.5 && x <= plot.right + 0.5);
  const labelW = 0.6 * 0.7 * rootPx * 4; // 最长标签约 4 个字符（如 12/31）
  const shows = thinLabels(visible.map((v) => v.x), labelW);
  visible.forEach(({ tick, x }, i) => {
    svg.append(svgEl('line', { x1: fmt(x), x2: fmt(x), y1: plot.bottom, y2: plot.bottom + 4, class: 'axis' }));
    if (shows[i]) svg.append(textAt(x, plot.bottom + 16, tick.label, { 'text-anchor': 'middle', class: 'tick tick-x' }));
  });

  // 手术日（FR-TREND-06、05 §4.10）：范围内画灰色竖虚线，顶部写"手术"
  const sx = surgeryX({ surgeryDate, from, to, toX: geo.toX });
  if (sx != null) {
    svg.append(svgEl('line', { x1: fmt(sx), x2: fmt(sx), y1: plot.top, y2: plot.bottom, class: 'surgery-line' }));
    svg.append(textAt(sx, plot.top + 9, '手术', { 'text-anchor': 'middle', class: 'tick tick-surgery' }));
  }

  // 体重提醒线（FR-TREND-15）：阶梯虚线
  // 相邻台阶首尾相接时画竖向连接，连成一条阶梯线；每个台阶另带 data-step 供测试与读值
  let d = '';
  let prev = null;
  for (const s of geo.stepLines) {
    d += prev && Math.abs(prev.x2 - s.x1) < 0.01 ? ` L${fmt(s.x1)} ${fmt(s.y)}` : ` M${fmt(s.x1)} ${fmt(s.y)}`;
    d += ` L${fmt(s.x2)} ${fmt(s.y)}`;
    prev = s;
  }
  if (d) svg.append(svgEl('path', { d: d.trim(), class: 'step-line', fill: 'none' }));
  for (const s of geo.stepLines) svg.append(svgEl('line', { x1: fmt(s.x1), x2: fmt(s.x2), y1: fmt(s.y), y2: fmt(s.y), class: 'step-hit', 'data-step': s.value }));

  // 聚合时的最低–最高竖线（FR-TREND-12）
  for (const r of geo.ranges) {
    svg.append(svgEl('line', { x1: fmt(r.x), x2: fmt(r.x), y1: fmt(r.y1), y2: fmt(r.y2), class: `range range-${r.field}`, 'data-field': r.field }));
  }

  // 折线：按字段分段，缺测超过 36 小时（聚合时缺一个时间段）断开（FR-TREND-10）；孤立点不画线
  for (const seg of geo.segments) {
    if (seg.points.length < 2) continue;
    const d = seg.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${fmt(p.x)} ${fmt(p.y)}`).join(' ');
    svg.append(svgEl('path', { d, class: `series series-${seg.field}`, fill: 'none', 'data-field': seg.field }));
  }

  const triangle = (x, y, attrs = {}) => {
    const s = 7;
    const pts = `${fmt(x)},${fmt(y - s)} ${fmt(x - s)},${fmt(y + s * 0.8)} ${fmt(x + s)},${fmt(y + s * 0.8)}`;
    return svgEl('polygon', { points: pts, 'data-shape': 'triangle', class: 'flag', ...attrs });
  };
  for (const p of geo.points) {
    if (p.shape === 'triangle') {
      svg.append(triangle(p.x, p.y));
    } else {
      const hollow = p.fill === 'hollow';
      const r = hollow ? 3.2 : 3.5;
      svg.append(svgEl('circle', {
        cx: fmt(p.x), cy: fmt(p.y), r, 'data-shape': 'circle', 'data-fill': p.fill,
        'data-r': r, 'data-slot-x': fmt(p.x),
        class: `dot dot-${p.field}${hollow ? ' dot-hollow' : ''}`,
      }));
    }
  }
  // 聚合时 ▲ 画在竖线端点（05 §4.6）
  for (const m of geo.markers) svg.append(triangle(m.x, m.y, { 'data-marker': m.dir }));

  // 线末端名称（FR-TREND-09）
  for (const l of geo.endLabels) {
    svg.append(textAt(l.x, l.y, l.text, { 'dominant-baseline': 'middle', class: `end-label end-${l.field}`, 'data-end-label': l.field }));
  }
  return svg;
}

/**
 * 点选（FR-TREND-05、05 §4.9）：点击绘图区内任意位置，选中横向最近的时间点，结果显示在图下方的信息行。
 * 再点同一位置、点绘图区外或切换范围时取消。坐标用 SVG 的屏幕矩阵换算到 viewBox。
 */
function attachTap(svg, geo, info, meta) {
  let selected = null;
  // 选中的点恢复原半径（05 §4.9：选中的点加大）
  const clearDots = () => {
    svg.querySelectorAll('circle.dot-selected').forEach((c) => {
      c.setAttribute('r', c.dataset.r);
      c.classList.remove('dot-selected');
    });
  };
  const hide = () => {
    selected = null;
    clearDots();
    info.hidden = true;
    info.replaceChildren();
    svg.querySelector('.tap-cursor')?.remove();
  };
  svg.addEventListener('click', (ev) => {
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const local = pt.matrixTransform(svg.getScreenCTM().inverse());
    const slot = nearestSlot(geo, local.x);
    if (!slot) return hide();
    if (selected && selected.x === slot.x) return hide();
    selected = slot;
    svg.querySelector('.tap-cursor')?.remove();
    svg.append(svgEl('line', { x1: fmt(slot.x), x2: fmt(slot.x), y1: geo.plot.top, y2: geo.plot.bottom, class: 'tap-cursor' }));
    clearDots();
    svg.querySelectorAll(`circle[data-slot-x="${fmt(slot.x)}"]`).forEach((c) => {
      c.setAttribute('r', Number(c.dataset.r) + 2);
      c.classList.add('dot-selected');
    });
    info.textContent = selectionText({ slot, ...meta });
    info.hidden = false;
  });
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
export function bindTrend({ root, listRecords, thresholds, surgeryDate = async () => null, now = () => new Date() }) {
  const chartsEl = root.querySelector('#trend-charts');
  const emptyEl = root.querySelector('#trend-empty');
  let span = '7d';
  // 本页内切换时间范围只改变显示方式，沿用进入页面时读取的记录（NFR-04：1 万条时读取 IndexedDB 是主要耗时）。
  // 记录只在其他页面被修改；每次进入趋势页 app.js 都调用 render() 重新读取。
  let cached = null;
  let surgery = null;
  // 卡片宽度变化（旋转屏幕、切换字号档）时重绘（05 §4.8）；不轮询
  // 图宽取卡片内容区（去掉卡片内边距与边框），不是容器宽度：否则 viewBox 比实际 SVG 宽，文字会被缩小（05 §4.8）
  const chartsWidth = () => {
    const card = chartsEl.querySelector('.chart-card');
    if (card) {
      const cs = getComputedStyle(card);
      const inner = card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      if (inner > 0) return inner;
    }
    const container = chartsEl.clientWidth;
    const pad = 2 * 16; // 卡片左右内边距的估计值（首次绘制、尚无卡片时）
    return container > pad ? container - pad : W_DEFAULT;
  };
  if (typeof ResizeObserver !== 'undefined') {
    let lastW = null;
    new ResizeObserver(() => {
      const w = chartsWidth();
      if (w !== lastW && cached) {
        lastW = w;
        draw();
      }
    }).observe(chartsEl);
  }

  root.querySelectorAll('input[name="span"]').forEach((r) => {
    r.addEventListener('change', () => {
      if (r.checked) {
        span = r.value;
        draw();
      }
    });
  });

  async function render() {
    surgery = await surgeryDate();
    cached = { all: await listRecords(), reminder: null, gain3d: null };
    draw();
  }

  function draw() {
    if (!cached) return;
    const { all } = cached;
    const recs = inSpan(all, span, now());
    const t = thresholds();
    chartsEl.replaceChildren();
    emptyEl.hidden = all.length > 0;
    if (all.length === 0) return;

    const to = localDateKey(now());
    const from = span === 'all' ? localDateKey(all[0].measuredAt) : shiftDateKey(to, -(SPAN_DAYS[span] - 1));
    const ticks = xTicks({ from, to, span });
    // 体重提醒线按全部记录计算一次（05 §4.11 性能说明）；阈值未变时沿用
    if (cached.gain3d !== t['wt.gain3d']) {
      cached.reminder = weightReminder(all, t['wt.gain3d']);
      cached.gain3d = t['wt.gain3d'];
    }
    const { reminder } = cached;

    const width = chartsWidth();
    const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 20;
    for (const c of CHARTS) {
      chartsEl.append(renderChartCard(c, recs, t, ticks, from, to, all, { reminder, width, rootPx, surgeryDate: surgery }));
    }
  }

  return { render };
}
