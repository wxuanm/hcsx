import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartGeometry, xTicks, weightChange } from '../../tavr/js/core/chart.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const at = (d, h = 8, m = 0) => toLocalIso(new Date(2026, 11, d, h, m));
const pt = (d, value, h = 8) => ({ t: Date.parse(at(d, h)), value, measuredAt: at(d, h) });
const RANGE = { low: 35.5, high: 37.3 };

test('T-CHART-01 Y 轴范围 = 数据与参考范围并集，上下各留 10%', () => {
  const g = chartGeometry({ points: [pt(1, 36.0), pt(2, 36.5)], refLow: 35.5, refHigh: 37.3, width: 300, height: 180 });
  // 并集 [35.5, 37.3]，跨度 1.8，上下各 10% → [35.32, 37.48]
  assert.ok(Math.abs(g.yMin - 35.32) < 1e-9, `yMin=${g.yMin}`);
  assert.ok(Math.abs(g.yMax - 37.48) < 1e-9, `yMax=${g.yMax}`);
});

test('T-CHART-01 数据超出参考范围时，Y 轴扩展到数据', () => {
  const g = chartGeometry({ points: [pt(1, 40.0)], refLow: 35.5, refHigh: 37.3, width: 300, height: 180 });
  assert.ok(g.yMax >= 40.0);
});

test('T-CHART-02 点的 x 坐标按实际时间线性映射；同一天两条记录 x 不同', () => {
  const g = chartGeometry({
    points: [pt(1, 36.0, 8), pt(1, 36.2, 20), pt(3, 36.4, 8)],
    refLow: 35.5, refHigh: 37.3, width: 300, height: 180,
  });
  const [a, b, c] = g.points;
  assert.notEqual(a.x, b.x, '同一天不同时刻 x 不同');
  assert.ok(a.x < b.x && b.x < c.x, '按时间递增');
  // 线性映射：b 的 x 占 a→c 的比例，应等于 b 的时间占 a→c 的比例
  const ratioTime = (Date.parse(at(1, 20)) - Date.parse(at(1, 8))) / (Date.parse(at(3, 8)) - Date.parse(at(1, 8)));
  const ratioX = (b.x - a.x) / (c.x - a.x);
  assert.ok(Math.abs(ratioTime - ratioX) < 1e-9, `ratioTime=${ratioTime} ratioX=${ratioX}`);
});

test('T-CHART-03 超出提示范围的点带标记（flag = true）', () => {
  const g = chartGeometry({ points: [pt(1, 36.0), pt(2, 38.0)], refLow: 35.5, refHigh: 37.3, width: 300, height: 180 });
  assert.equal(g.points[0].flag, false);
  assert.equal(g.points[1].flag, true);
});

test('T-CHART-04 空数据 → 返回空状态标记，不抛错；单点数据 → 正常绘制', () => {
  const empty = chartGeometry({ points: [], refLow: 35.5, refHigh: 37.3, width: 300, height: 180 });
  assert.equal(empty.empty, true);
  const single = chartGeometry({ points: [pt(1, 36.0)], refLow: 35.5, refHigh: 37.3, width: 300, height: 180 });
  assert.equal(single.empty, false);
  assert.equal(single.points.length, 1);
  assert.ok(Number.isFinite(single.points[0].x) && Number.isFinite(single.points[0].y));
});

test('T-CHART-05 几何输出仅含数字与固定标签，不含用户文本', () => {
  const g = chartGeometry({ points: [pt(1, 36.0)], refLow: 35.5, refHigh: 37.3, width: 300, height: 180 });
  for (const p of g.points) {
    // shape 是 ▲/● 标记（NFR-03），属于固定字段，不是用户文本
    // t 为时间戳数字（点选用，T-CHART-27）；measuredAt 为 ISO 时间；均不是用户文本
    assert.deepEqual(Object.keys(p).sort(), ['fill', 'flag', 'measuredAt', 'shape', 't', 'value', 'x', 'y'].sort());
  }
});

test('T-CHART-06 X 轴刻度：7 天按日、30 天按周、全部按月', () => {
  const from = '2026-12-01';
  const to = '2026-12-07';
  assert.equal(xTicks({ from, to, span: '7d' }).length, 7);
  const monthly = xTicks({ from: '2026-10-01', to: '2026-12-31', span: 'all' });
  assert.deepEqual(monthly.map((t) => t.label), ['10月', '11月', '12月']);
  const weekly = xTicks({ from: '2026-11-09', to: '2026-12-08', span: '30d' });
  assert.ok(weekly.length >= 4 && weekly.length <= 5, `周刻度数量 ${weekly.length}`);
});

test('T-CHART-07 超阈值点输出 ▲ 形状标记（shape 字段），与颜色同时区分', () => {
  const g = chartGeometry({ points: [pt(1, 38.0)], refLow: 35.5, refHigh: 37.3, width: 300, height: 180 });
  assert.equal(g.points[0].shape, 'triangle');
  const ok = chartGeometry({ points: [pt(1, 36.0)], refLow: 35.5, refHigh: 37.3, width: 300, height: 180 });
  assert.equal(ok.points[0].shape, 'circle');
});

test('T-CHART-08 参考范围图例为"参考范围（当前设置）"；输出不含"正常""异常"', () => {
  const g = chartGeometry({ points: [pt(1, 36.0)], refLow: 35.5, refHigh: 37.3, width: 300, height: 180 });
  assert.equal(g.legend.reference, '参考范围（当前设置）');
  const all = JSON.stringify(g);
  assert.equal(all.includes('正常'), false);
  assert.equal(all.includes('异常'), false);
});

test('FR-TREND-04 体重较近 3 天最低值变化：本次 − 窗口最低（与 AR-WT 同规则）', () => {
  const recs = [
    { measuredAt: at(5), weight: 60.0, alerts: [], symptoms: [] },
    { measuredAt: at(6), weight: 61.0, alerts: [], symptoms: [] },
    { measuredAt: at(8), weight: 61.6, alerts: [], symptoms: [] },
  ];
  const w = weightChange(recs.slice(0, 2), 3, at(8), 61.6);
  // 窗口 [D−3, D] = 12-05 … 12-08 内，且早于本次：最低为 60.0 → 增加 1.6
  assert.equal(w.delta, 1.6);
  assert.equal(w.min, 60.0);
});

test('FR-TREND-04 体重：无历史 → delta 为 null', () => {
  const w = weightChange([], 7, at(8), 61);
  assert.equal(w.delta, null);
});

test('T-CHART-03 血压：舒张压点用舒张压阈值判定（不沿用收缩压阈值）', () => {
  // 收缩压 140 为收缩压偏高线；舒张压 95 超过舒张压偏高线 90，应被标记
  const g = chartGeometry({
    points: [
      { t: Date.parse(at(1)), value: 120, measuredAt: at(1), field: 'sys', flagAbove: 140, flagBelow: 90 },
      { t: Date.parse(at(1)), value: 95, measuredAt: at(1), field: 'dia', flagAbove: 90, flagBelow: 60 },
    ],
    refLow: 90, refHigh: 140, width: 300, height: 180,
  });
  assert.equal(g.points[0].flag, false, '收缩压 120 未超');
  assert.equal(g.points[1].flag, true, '舒张压 95 超过舒张压阈值 90');
});
