// 趋势图第一步：坐标轴、阈值数值、血压线名称、缺测断线（FR-TREND-07~10、05 §4.1~4.4、07 §2.6）。测试数据全部虚构。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartGeometry, xTicks, niceTicks, splitSegments, spreadLabels, PLOT } from '../../tavr/js/core/chart.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const at = (d, h = 8, m = 0) => toLocalIso(new Date(2026, 11, d, h, m));
const pt = (d, value, h = 8) => ({ t: Date.parse(at(d, h)), value, measuredAt: at(d, h) });
const sp = (d, h, value, field) => ({ t: Date.parse(at(d, h)), value, measuredAt: at(d, h), field });

const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;
// 7 天范围：12-05 00:00 至 12-11 24:00（= 12-12 00:00）
const span7 = { tFrom: Date.parse(at(5, 0)), tTo: Date.parse(at(12, 0)) };
const size = { width: 320, height: 180 };
const temp = { ...size, ...span7, refLow: 35.5, refHigh: 37.3 };

test('T-CHART-09 X 轴按时间范围映射：只有最近 3 天有数据时不铺满全宽', () => {
  const g = chartGeometry({ ...temp, points: [pt(9, 36.0), pt(10, 36.2), pt(11, 36.4)] });
  const w = g.plot.right - g.plot.left;
  const expected = g.plot.left + ((Date.parse(at(9, 8)) - span7.tFrom) / (7 * DAY)) * w;
  assert.ok(Math.abs(g.points[0].x - expected) < 1e-9, `x=${g.points[0].x} expected=${expected}`);
  assert.ok(g.points[0].x > g.plot.left + w / 2, '最早一点在绘图区右半部');
});

test('T-CHART-09 某日 12:00 的点落在该日刻度与次日刻度之间；单点不贴左边缘', () => {
  const g = chartGeometry({ ...temp, points: [pt(7, 36.0, 12)] });
  const day7 = g.toX(Date.parse(at(7, 0)));
  const day8 = g.toX(Date.parse(at(8, 0)));
  assert.ok(g.points[0].x > day7 && g.points[0].x < day8);
  assert.ok(g.points[0].x > g.plot.left + 1, '单点不贴边');
});

test('T-CHART-09 点坐标落在绘图区内（y 在 plot.top~plot.bottom 之间）', () => {
  const g = chartGeometry({ ...temp, points: [pt(9, 36.0), pt(10, 39.0)] });
  for (const p of g.points) {
    assert.ok(p.x >= g.plot.left && p.x <= g.plot.right);
    assert.ok(p.y >= g.plot.top && p.y <= g.plot.bottom);
  }
});

test('T-CHART-10 最小跨度：只有一条体重 61.4 → 跨度 ≥ 2.0 kg，以 61.4 为中心', () => {
  const g = chartGeometry({ ...size, ...span7, points: [pt(9, 61.4)], minSpan: 2.0 });
  const inner = (g.yMax - g.yMin) / 1.2; // 去掉上下各 10% 留白
  assert.ok(inner >= 2.0 - 1e-9, `跨度 ${inner}`);
  assert.ok(Math.abs((g.yMax + g.yMin) / 2 - 61.4) < 1e-9, '以数据为中心');
});

test('T-CHART-10 数据与阈值跨度已超过最小跨度时不再扩展', () => {
  const g = chartGeometry({ ...temp, points: [pt(9, 36.0)], minSpan: 1.0 });
  // 并集 [35.5, 37.3] 跨度 1.8 > 1.0 → 与 T-CHART-01 相同
  assert.ok(Math.abs(g.yMin - 35.32) < 1e-9, `yMin=${g.yMin}`);
  assert.ok(Math.abs(g.yMax - 37.48) < 1e-9, `yMax=${g.yMax}`);
});

test('T-CHART-11 Y 轴刻度整齐：步长 ∈ {1,2,5}×10ⁿ，个数 3~7，落在范围内', () => {
  const check = (lo, hi, step, decimals) => {
    const ticks = niceTicks(lo, hi);
    assert.ok(ticks.length >= 3 && ticks.length <= 7, `[${lo},${hi}] 个数 ${ticks.length}`);
    for (const t of ticks) {
      assert.ok(t.value >= lo - 1e-9 && t.value <= hi + 1e-9, `${t.value} 在 [${lo},${hi}] 内`);
      assert.ok(Math.abs(t.value / step - Math.round(t.value / step)) < 1e-9, `${t.value} 是 ${step} 的倍数`);
    }
    assert.ok(Math.abs(ticks[1].value - ticks[0].value - step) < 1e-9, `[${lo},${hi}] 步长应为 ${step}`);
    assert.equal(ticks[0].label.split('.')[1]?.length ?? 0, decimals);
  };
  check(80, 160, 20, 0);
  check(35.3, 37.5, 0.5, 1);
  check(1.9, 14.1, 2, 0);
  check(55, 95, 10, 0);
  check(60.2, 62.6, 0.5, 1);
  const t = niceTicks(35.3, 37.5);
  assert.equal(t.find((x) => x.value === 36.5).label, '36.5');
  assert.equal(t.find((x) => x.value === 36).label, '36.0');
});

test('T-CHART-11 chartGeometry 输出 Y 刻度及其 y 坐标', () => {
  const g = chartGeometry({ ...temp, points: [pt(9, 36.6)] });
  assert.ok(g.yTicks.length >= 3);
  for (const t of g.yTicks) assert.ok(Math.abs(t.y - g.toY(t.value)) < 1e-9);
});

const bp = (diaHigh, extra = {}) => ({
  ...size, ...span7, refLow: 90, refHigh: 140, minLabelGap: 12,
  thresholds: [{ value: 90, kind: 'band' }, { value: 140, kind: 'band' }, { value: diaHigh, kind: 'line' }],
  ...extra,
});

test('T-CHART-12 阈值标注：输出 y 与数值；靠近阈值的普通刻度隐藏；同值只标一次', () => {
  const g = chartGeometry({ ...bp(90), points: [pt(9, 120)] });
  assert.deepEqual(g.thresholdLabels.map((l) => l.value).sort((a, b) => a - b), [90, 140], '90 只标一次');
  for (const l of g.thresholdLabels) assert.ok(Math.abs(l.y - g.toY(l.value)) < 1e-9);
  for (const t of g.yTicks) {
    const near = g.thresholdLabels.some((l) => Math.abs(l.y - t.y) < 12);
    assert.equal(t.hidden, near, `刻度 ${t.label}`);
  }
  assert.equal(g.thresholdLabels.find((l) => l.value === 140).label, '140');
});

test('T-CHART-12 虚线提示线只输出 kind 为 line 的阈值', () => {
  const g = chartGeometry({ ...bp(90), points: [pt(9, 120)] });
  assert.equal(g.thresholdLines.length, 1);
  assert.equal(g.thresholdLines[0].value, 90);
});

test('T-CHART-13 血压：舒张压提示线计入 Y 轴范围，随 bp.diaHigh 变化', () => {
  const a = chartGeometry({ ...bp(60, { refLow: 120, thresholds: [{ value: 120, kind: 'band' }, { value: 140, kind: 'band' }, { value: 60, kind: 'line' }] }), points: [pt(9, 130)] });
  assert.ok(a.yMin < 60, `yMin=${a.yMin} 应低于 60`);
  const b = chartGeometry({ ...bp(100), points: [pt(9, 130)] });
  const c = chartGeometry({ ...bp(70), points: [pt(9, 130)] });
  assert.notEqual(b.thresholdLines[0].y, c.thresholdLines[0].y);
  assert.ok(Math.abs(b.thresholdLines[0].y - b.toY(100)) < 1e-9);
});

test('T-CHART-14 缺测断线：间隔 36 小时不断开，36 小时 1 分断开；孤立点单独成段', () => {
  const t0 = Date.parse(at(5, 8));
  const p = (t) => ({ t });
  assert.equal(splitSegments([p(t0), p(t0 + 36 * HOUR)]).length, 1);
  assert.equal(splitSegments([p(t0), p(t0 + 36 * HOUR + 60000)]).length, 2);
  const segs = splitSegments([p(t0), p(t0 + 12 * HOUR), p(t0 + 72 * HOUR), p(t0 + 144 * HOUR), p(t0 + 150 * HOUR)]);
  assert.deepEqual(segs.map((s) => s.length), [2, 1, 2]);
  assert.deepEqual(splitSegments([]), []);
});

test('T-CHART-14 chartGeometry 按字段分段输出（血压两条线各自判断）；点保留字段', () => {
  const g = chartGeometry({
    ...size, ...span7, refLow: 90, refHigh: 140,
    points: [sp(5, 8, 130, 'sys'), sp(5, 8, 80, 'dia'), sp(5, 20, 128, 'sys'), sp(5, 20, 78, 'dia'),
      sp(8, 8, 132, 'sys'), sp(8, 8, 82, 'dia'), sp(8, 20, 126, 'sys')],
  });
  assert.deepEqual(g.segments.filter((s) => s.field === 'sys').map((s) => s.points.length), [2, 2]);
  assert.deepEqual(g.segments.filter((s) => s.field === 'dia').map((s) => s.points.length), [2, 1]);
  assert.ok(g.points.every((p) => p.field === 'sys' || p.field === 'dia'));
});

test('T-CHART-15 线末端名称：两点相近时推开到 ≥ minLabelGap；相距较远时保持原高度', () => {
  const near = spreadLabels([{ key: 'sys', y: 100 }, { key: 'dia', y: 104 }], 12, 0, 180);
  assert.ok(Math.abs(near[0].y - near[1].y) >= 12 - 1e-9);
  assert.ok(Math.abs((near[0].y + near[1].y) / 2 - 102) < 1e-9, '对称推开');
  const far = spreadLabels([{ key: 'sys', y: 40 }, { key: 'dia', y: 120 }], 12, 0, 180);
  assert.deepEqual(far.map((l) => l.y), [40, 120]);
  const edge = spreadLabels([{ key: 'sys', y: 2 }, { key: 'dia', y: 4 }], 12, 0, 180);
  assert.ok(edge.every((l) => l.y >= 0 && l.y <= 180), '不越出绘图区');
  assert.ok(Math.abs(edge[0].y - edge[1].y) >= 12 - 1e-9);
});

test('T-CHART-15 chartGeometry 为每个字段输出末端名称位置（最后一点右侧）', () => {
  const g = chartGeometry({
    ...size, ...span7, refLow: 90, refHigh: 140, minLabelGap: 12,
    points: [sp(9, 8, 130, 'sys'), sp(9, 8, 80, 'dia'), sp(10, 8, 95, 'sys'), sp(10, 8, 92, 'dia')],
    endLabels: { sys: '收缩压', dia: '舒张压' },
  });
  assert.equal(g.endLabels.length, 2);
  const sys = g.endLabels.find((l) => l.field === 'sys');
  const dia = g.endLabels.find((l) => l.field === 'dia');
  assert.equal(sys.text, '收缩压');
  assert.ok(sys.x > g.points.find((p) => p.field === 'sys' && p.value === 95).x);
  assert.ok(Math.abs(sys.y - dia.y) >= 12 - 1e-9);
});

test('T-CHART-16 同一日期在四张图中的 x 相同（相同边距与时间映射）', () => {
  const mk = (v, refLow, refHigh) => chartGeometry({ ...size, ...span7, refLow, refHigh, points: [pt(9, v)] });
  const xs = [mk(130, 90, 140), mk(70, 50, 100), mk(61.4), mk(36.6, 35.5, 37.3)].map((g) => g.toX(Date.parse(at(8, 0))));
  assert.ok(xs.every((x) => Math.abs(x - xs[0]) < 1e-9), xs.join(','));
  assert.ok(PLOT.left > 0 && PLOT.right > 0, '左右留出刻度与名称位置');
});

test('T-CHART-16 体重（无参考范围）不输出参考带与阈值标注', () => {
  const g = chartGeometry({ ...size, ...span7, points: [pt(9, 61.4), pt(10, 61.6)], minSpan: 2.0 });
  assert.equal(g.refBand, null);
  assert.deepEqual(g.thresholdLabels, []);
  assert.ok(g.yMin > 55, `yMin=${g.yMin}：Y 轴不再拉到 0`);
});

test('T-CHART-06 7 天 / 30 天标签：首个与跨月首个写 月/日，其余只写日', () => {
  assert.deepEqual(xTicks({ from: '2026-11-29', to: '2026-12-05', span: '7d' }).map((t) => t.label),
    ['11/29', '30', '12/1', '2', '3', '4', '5']);
  assert.deepEqual(xTicks({ from: '2026-11-12', to: '2026-12-11', span: '30d' }).map((t) => t.label),
    ['11/16', '23', '30', '12/7']);
});

test('T-CHART-17 体重变化行：3 天与 wt.gain3d、7 天与 wt.gain7d 比较；四舍五入到 0.1 后比较', async () => {
  const { weightChangeLines } = await import('../../tavr/js/core/chart.js');
  const t = { 'wt.gain3d': 1.5, 'wt.gain7d': 2.5 };
  const w = (d, weight) => ({ measuredAt: at(d), weight });
  const latestOf = (recs) => recs.at(-1);
  const run = (recs) => weightChangeLines(recs, latestOf(recs), t);

  // 7 天 +1.6：未达 wt.gain7d 2.5 → 不标；3 天窗口内无更早记录 → 暂无可比
  let [d3, d7] = run([w(2, 60.0), w(9, 61.6)]);
  assert.equal(d3.delta, null);
  assert.equal(d7.delta, 1.6);
  assert.equal(d7.over, false, '7 天 +1.6 不应按 3 天阈值标 ⚠');
  // 7 天 +2.5 → 标
  [d3, d7] = run([w(2, 59.1), w(9, 61.6)]);
  assert.equal(d7.delta, 2.5);
  assert.equal(d7.over, true);
  // 3 天 +1.5 → 标；+1.4 → 不标
  [d3] = run([w(7, 60.1), w(9, 61.6)]);
  assert.equal(d3.delta, 1.5);
  assert.equal(d3.over, true);
  [d3] = run([w(7, 60.2), w(9, 61.6)]);
  assert.equal(d3.delta, 1.4);
  assert.equal(d3.over, false);
  // 浮点：61.6 − 60.1000000001 ≈ 1.4999… → 四舍五入为 1.5 → 标
  [d3] = run([w(7, 60.1000000001), w(9, 61.6)]);
  assert.equal(d3.over, true);
  assert.deepEqual([d3.label, d7.label], ['较近 3 天最低值', '较近 7 天最低值']);
});
