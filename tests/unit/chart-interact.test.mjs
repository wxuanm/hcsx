// 趋势图第二步第二批：按实际宽度绘制、点选查看数值、手术日（FR-TREND-05/06/14、05 §4.8~4.10、07 §2.6）。测试数据全部虚构。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chartGeometry, marginsFor, thinLabels, nearestSlot, selectionText, surgeryX, PLOT,
} from '../../tavr/js/core/chart.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const at = (d, h = 8, m = 0, month = 11) => toLocalIso(new Date(2026, month, d, h, m));
const sp = (d, h, value, field, extra = {}) => ({ t: Date.parse(at(d, h)), value, measuredAt: at(d, h), field, ...extra });
const span7 = { tFrom: Date.parse(at(5, 0)), tTo: Date.parse(at(12, 0)) };
const span30 = { tFrom: Date.parse(at(1, 0)), tTo: Date.parse(at(31, 0)) };
const BP = { flagAbove: 140, flagBelow: 90 };
const DIA = { flagAbove: 90, flagBelow: -Infinity };
const geoAt = (width, rootPx = 20, extra = {}) => chartGeometry({
  ...span7, width, height: 10 * rootPx, rootPx, refLow: 90, refHigh: 140,
  points: [sp(9, 8, 120, 'sys')], ...extra,
});

test('T-CHART-25 宽度与边距：width 360 与 600 时点的 x 在各自绘图区内比例相同', () => {
  const a = geoAt(360);
  const b = geoAt(600);
  const fa = (a.points[0].x - a.plot.left) / (a.plot.right - a.plot.left);
  const fb = (b.points[0].x - b.plot.left) / (b.plot.right - b.plot.left);
  assert.ok(Math.abs(fa - fb) < 1e-9, `${fa} vs ${fb}`);
  assert.ok(b.plot.right - b.plot.left > a.plot.right - a.plot.left, '宽的绘图区更宽');
});

test('T-CHART-25 边距随根字号线性变化：字号 14 与 16.8 的左边距之比 = 1.2', () => {
  const m14 = marginsFor(14);
  const m168 = marginsFor(16.8);
  // 边距以 0.1px 取整，比值与 1.2 的偏差不超过取整误差
  assert.ok(Math.abs(m168.left / m14.left - 1.2) < 0.01, `${m168.left / m14.left}`);
  assert.ok(Math.abs(m168.right / m14.right - 1.2) < 0.01);
  assert.ok(Math.abs(m168.bottom / m14.bottom - 1.2) < 0.01);
});

test('T-CHART-25 几何使用当前根字号的边距；PLOT 与大档（20px）一致', () => {
  assert.equal(geoAt(360, 14).plot.left, marginsFor(14).left);
  assert.equal(geoAt(360, 20).plot.left, marginsFor(20).left);
  assert.deepEqual(PLOT, marginsFor(20));
});

test('T-CHART-26 日期标签隔显：间距小于标签宽度 → 只显示第 1、3、5…；间距足够 → 全部显示', () => {
  assert.deepEqual(thinLabels([10, 20, 30, 40, 50], 25), [true, false, true, false, true]);
  assert.deepEqual(thinLabels([10, 40, 70], 25), [true, true, true]);
  assert.deepEqual(thinLabels([], 25), []);
  assert.deepEqual(thinLabels([10], 25), [true]);
});

test('T-CHART-27 点击选中：返回横向距离最近的时间点；等距时取较晚的一个', () => {
  const g = chartGeometry({ ...span7, width: 360, height: 200, refLow: 90, refHigh: 140,
    points: [sp(9, 8, 120, 'sys'), sp(10, 8, 122, 'sys')] });
  const [a, b] = g.points;
  assert.equal(nearestSlot(g, a.x + 1).items[0].measuredAt, at(9, 8));
  assert.equal(nearestSlot(g, b.x - 1).items[0].measuredAt, at(10, 8));
  assert.equal(nearestSlot(g, (a.x + b.x) / 2).items[0].measuredAt, at(10, 8), '等距取较晚');
  assert.equal(nearestSlot(g, g.plot.left - 5), null, '绘图区左侧之外');
  assert.equal(nearestSlot(g, g.plot.right + 5), null, '绘图区右侧之外');
});

test('T-CHART-27 同一时间的血压收缩压与舒张压作为一个时间点返回', () => {
  const g = chartGeometry({ ...span7, width: 360, height: 200, refLow: 90, refHigh: 140,
    points: [sp(9, 8, 130, 'sys', BP), sp(9, 8, 80, 'dia', DIA)] });
  const hit = nearestSlot(g, g.points[0].x);
  assert.equal(hit.items.length, 2);
  assert.deepEqual(hit.items.map((i) => i.field), ['sys', 'dia']);
});

test('T-CHART-27 按日聚合时点击的是时间段（返回该段全部字段）', () => {
  const g = chartGeometry({ ...span30, width: 360, height: 200, refLow: 90, refHigh: 140, aggregate: 'day', decimals: 0,
    points: [sp(7, 8, 118, 'sys', BP), sp(7, 20, 146, 'sys', BP), sp(7, 8, 74, 'dia', DIA)] });
  const hit = nearestSlot(g, g.points[0].x);
  assert.equal(hit.items.length, 2);
  assert.equal(hit.items[0].n, 2);
});

test('T-CHART-28 选中信息文字（不聚合）：日期、时间、时段、数值；超出时末尾加 ▲ 超出提示范围', () => {
  const g = chartGeometry({ ...span7, width: 360, height: 200, refLow: 90, refHigh: 140, periodShapes: true,
    points: [sp(7, 8, 132, 'sys', { ...BP, period: 'morning' }), sp(7, 8, 78, 'dia', { ...DIA, period: 'morning' })] });
  assert.equal(
    selectionText({ slot: nearestSlot(g, g.points[0].x), name: '血压', unit: 'mmHg', decimals: 0, aggregate: 'none' }),
    '12月7日 08:00 早上 · 血压 132/78 mmHg',
  );
  const g2 = chartGeometry({ ...span7, width: 360, height: 200, refLow: 90, refHigh: 140, periodShapes: true,
    points: [sp(7, 14, 146, 'sys', { ...BP, period: 'noon' }), sp(7, 14, 78, 'dia', { ...DIA, period: 'noon' })] });
  assert.equal(
    selectionText({ slot: nearestSlot(g2, g2.points[0].x), name: '血压', unit: 'mmHg', decimals: 0, aggregate: 'none' }),
    '12月7日 14:00 中午 · 血压 146/78 mmHg ▲ 超出提示范围',
  );
});

test('T-CHART-28 选中信息文字（按日聚合）：次数、平均、最高、最低', () => {
  const g = chartGeometry({ ...span30, width: 360, height: 200, refLow: 90, refHigh: 140, aggregate: 'day', decimals: 0,
    points: [
      sp(7, 8, 118, 'sys', BP), sp(7, 14, 120, 'sys', BP), sp(7, 20, 146, 'sys', BP),
      sp(7, 8, 74, 'dia', DIA), sp(7, 14, 74, 'dia', DIA), sp(7, 20, 92, 'dia', DIA),
    ] });
  assert.equal(
    selectionText({ slot: nearestSlot(g, g.points[0].x), name: '血压', unit: 'mmHg', decimals: 0, aggregate: 'day' }),
    '12月7日 · 3 次 · 平均 128/80 · 最高 146/92 · 最低 118/74 mmHg',
  );
});

test('T-CHART-28 选中信息文字（按周）：日期写周一至周日', () => {
  // 2026-12-01 为周二，所在周为 11 月 30 日（周一）至 12 月 6 日（周日）
  const g = chartGeometry({ ...span30, width: 360, height: 200, refLow: 50, refHigh: 100, aggregate: 'week', decimals: 0,
    points: [sp(1, 8, 70, 'hr'), sp(3, 8, 80, 'hr')] });
  assert.equal(
    selectionText({ slot: nearestSlot(g, g.points[0].x), name: '心率', unit: '次/分', decimals: 0, aggregate: 'week' }),
    '11月30日–12月6日 · 2 次 · 平均 75 · 最高 80 · 最低 70 次/分',
  );
});

test('T-CHART-29 手术日：范围内 → 该日 12:00 的 x；范围外或未设置 → null；边界日期含在内', () => {
  const g = geoAt(360);
  const x = surgeryX({ surgeryDate: '2026-12-09', from: '2026-12-05', to: '2026-12-11', toX: g.toX });
  assert.ok(Math.abs(x - g.toX(Date.parse(at(9, 12)))) < 1e-9);
  assert.equal(surgeryX({ surgeryDate: '2026-11-20', from: '2026-12-05', to: '2026-12-11', toX: g.toX }), null);
  assert.equal(surgeryX({ surgeryDate: null, from: '2026-12-05', to: '2026-12-11', toX: g.toX }), null);
  assert.ok(surgeryX({ surgeryDate: '2026-12-05', from: '2026-12-05', to: '2026-12-11', toX: g.toX }) != null, '起始日含在内');
  assert.ok(surgeryX({ surgeryDate: '2026-12-11', from: '2026-12-05', to: '2026-12-11', toX: g.toX }) != null, '结束日含在内');
});
