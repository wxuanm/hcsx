// 趋势图第二步第一批：聚合、早晚点形、文字摘要、体重提醒线（FR-TREND-11~13/15、05 §4.5~4.7、§4.11、07 §2.6）。测试数据全部虚构。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartGeometry, aggregationFor, trendSummary, weightReminder, weightChange } from '../../tavr/js/core/chart.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const at = (d, h = 8, m = 0, month = 11) => toLocalIso(new Date(2026, month, d, h, m));
const sp = (d, h, value, field, extra = {}) => ({ t: Date.parse(at(d, h)), value, measuredAt: at(d, h), field, ...extra });
const size = { width: 320, height: 200 };
// 30 天范围：12-01 00:00 至 12-30 24:00
const span30 = { tFrom: Date.parse(at(1, 0)), tTo: Date.parse(at(31, 0)) };
const span7 = { tFrom: Date.parse(at(5, 0)), tTo: Date.parse(at(12, 0)) };
const BP = { flagAbove: 140, flagBelow: 90 };
const DIA = { flagAbove: 90, flagBelow: -Infinity };
const HR = { flagAbove: 100, flagBelow: 50 };

test('T-CHART-18 聚合方式按时间范围天数：≤7 不聚合，8~90 按日，>90 按周', () => {
  assert.equal(aggregationFor('2026-12-05', '2026-12-11'), 'none');
  assert.equal(aggregationFor('2026-12-04', '2026-12-11'), 'day');
  assert.equal(aggregationFor('2026-11-12', '2026-12-11'), 'day');
  assert.equal(aggregationFor('2026-09-13', '2026-12-11'), 'day', '90 天');
  assert.equal(aggregationFor('2026-09-12', '2026-12-11'), 'week', '91 天');
  assert.equal(aggregationFor('2026-12-11', '2026-12-11'), 'none', '只有今天');
});

test('T-CHART-19 按日聚合：平均点在该日 12:00，竖线从最低到最高；只有 1 次不画竖线', () => {
  const g = chartGeometry({
    ...size, ...span30, refLow: 90, refHigh: 140, aggregate: 'day', decimals: 0,
    points: [sp(7, 8, 118, 'sys', BP), sp(7, 14, 130, 'sys', BP), sp(7, 20, 136, 'sys', BP), sp(9, 8, 120, 'sys', BP)],
  });
  assert.equal(g.points.length, 2);
  const [d7, d9] = g.points;
  assert.equal(d7.value, 128, '(118+130+136)/3 = 128');
  assert.ok(Math.abs(d7.x - g.toX(Date.parse(at(7, 12)))) < 1e-9, 'x 在 12:00');
  assert.ok(Math.abs(d7.y - g.toY(128)) < 1e-9);
  assert.equal(d7.n, 3);
  assert.equal(d9.n, 1);
  assert.equal(g.ranges.length, 1, '只有 12-07 有竖线');
  assert.ok(Math.abs(g.ranges[0].y1 - g.toY(136)) < 1e-9 && Math.abs(g.ranges[0].y2 - g.toY(118)) < 1e-9);
  assert.equal(g.ranges[0].x, d7.x);
});

test('T-CHART-19 平均值小数位：decimals 0 取整，decimals 1 保留 1 位', () => {
  const bp = chartGeometry({ ...size, ...span30, aggregate: 'day', decimals: 0,
    points: [sp(7, 8, 118, 'sys'), sp(7, 20, 131, 'sys')] });
  assert.equal(bp.points[0].value, 125, '124.5 → 125');
  const wt = chartGeometry({ ...size, ...span30, aggregate: 'day', decimals: 1,
    points: [sp(7, 8, 61.2, 'weight'), sp(7, 20, 61.3, 'weight'), sp(7, 22, 61.7, 'weight')] });
  assert.equal(wt.points[0].value, 61.4);
});

test('T-CHART-20 聚合时 ▲ 在竖线端点：高于上限在最高端，低于下限在最低端；平均点不是 ▲', () => {
  const g = chartGeometry({
    ...size, ...span30, refLow: 50, refHigh: 100, aggregate: 'day', decimals: 0,
    points: [
      sp(3, 8, 70, 'hr', HR), sp(3, 20, 45, 'hr', HR), // 低
      sp(4, 8, 105, 'hr', HR), sp(4, 20, 45, 'hr', HR), // 高 + 低
      sp(5, 8, 70, 'hr', HR), sp(5, 20, 80, 'hr', HR), // 无
    ],
  });
  const at3 = g.markers.filter((m) => m.x === g.points[0].x);
  assert.deepEqual(at3.map((m) => m.dir), ['low']);
  assert.ok(Math.abs(at3[0].y - g.toY(45)) < 1e-9);
  const at4 = g.markers.filter((m) => m.x === g.points[1].x);
  assert.deepEqual(at4.map((m) => m.dir).sort(), ['high', 'low']);
  assert.ok(Math.abs(at4.find((m) => m.dir === 'high').y - g.toY(105)) < 1e-9);
  assert.equal(g.markers.filter((m) => m.x === g.points[2].x).length, 0);
  assert.ok(g.points.every((p) => p.shape === 'circle'), '平均点都是圆');
});

test('T-CHART-20 聚合时舒张压按 bp.diaHigh 判定；只有 1 次且超出 → 该点本身为 ▲', () => {
  const g = chartGeometry({
    ...size, ...span30, refLow: 90, refHigh: 140, aggregate: 'day', decimals: 0,
    points: [sp(3, 8, 95, 'dia', DIA), sp(3, 20, 80, 'dia', DIA), sp(3, 20, 60, 'dia', DIA), sp(4, 8, 150, 'sys', BP)],
  });
  const dia = g.markers.filter((m) => m.field === 'dia');
  assert.deepEqual(dia.map((m) => m.dir), ['high']);
  const sys = g.points.find((p) => p.field === 'sys');
  assert.equal(sys.shape, 'triangle');
  assert.equal(g.markers.filter((m) => m.field === 'sys').length, 0);
});

test('T-CHART-21 聚合后断线：按日缺一天即断开；按周缺一周即断开', () => {
  const day = chartGeometry({ ...size, ...span30, aggregate: 'day',
    points: [sp(1, 8, 120, 'sys'), sp(2, 8, 122, 'sys'), sp(4, 8, 124, 'sys')] });
  assert.deepEqual(day.segments.map((s) => s.points.length), [2, 1]);
  // 按周：2026-09-07（周一）起；第 1、2、4 周有数据
  const wk = (month, d) => ({ t: Date.parse(at(d, 8, 0, month)), value: 120, measuredAt: at(d, 8, 0, month), field: 'sys' });
  const week = chartGeometry({ ...size, tFrom: Date.parse(at(7, 0, 0, 8)), tTo: Date.parse(at(31, 0)), aggregate: 'week',
    points: [wk(8, 8), wk(8, 10), wk(8, 15), wk(8, 30)] });
  assert.equal(week.points.length, 3, '9-08 与 9-10 同一周');
  assert.deepEqual(week.segments.map((s) => s.points.length), [2, 1]);
});

test('T-CHART-21 按周聚合：点在该周与时间范围交集的中点', () => {
  // 范围从 2026-09-09（周三）开始，第一周交集为 9-09 00:00 ~ 9-14 00:00
  const tFrom = Date.parse(at(9, 0, 0, 8));
  const g = chartGeometry({ ...size, tFrom, tTo: Date.parse(at(31, 0)), aggregate: 'week',
    points: [{ t: Date.parse(at(10, 8, 0, 8)), value: 120, measuredAt: at(10, 8, 0, 8), field: 'sys' }] });
  const mid = (tFrom + Date.parse(at(14, 0, 0, 8))) / 2;
  assert.ok(Math.abs(g.points[0].x - g.toX(mid)) < 1e-9);
  assert.equal(g.points[0].key, '2026-09-07', '周的起始日（周一）');
});

test('T-CHART-22 1 万条记录按周聚合：每个字段 ≤ 530 个时间段，耗时 < 200ms', () => {
  const start = new Date(2017, 0, 2, 8).getTime();
  const pts = [];
  for (let i = 0; i < 3650; i += 1) {
    for (const h of [0, 6, 12]) {
      const t = start + i * 86_400_000 + h * 3_600_000;
      pts.push({ t, value: 110 + (i % 40), measuredAt: toLocalIso(new Date(t)), field: 'sys', ...BP });
      pts.push({ t, value: 70 + (i % 25), measuredAt: toLocalIso(new Date(t)), field: 'dia', ...DIA });
    }
  }
  const t0 = performance.now();
  const g = chartGeometry({ ...size, tFrom: start, tTo: start + 3650 * 86_400_000, refLow: 90, refHigh: 140, aggregate: 'week', points: pts });
  const ms = performance.now() - t0;
  const sys = g.points.filter((p) => p.field === 'sys').length;
  assert.ok(sys <= 530, `sys 时间段 ${sys}`);
  assert.ok(ms < 200, `耗时 ${ms.toFixed(1)}ms`);
});

test('T-CHART-23 早晚点形：morning 实心，noon / evening 空心；▲ 不变；体重体温与聚合时均为实心', () => {
  const pts = [
    sp(6, 8, 120, 'sys', { period: 'morning' }), sp(6, 14, 122, 'sys', { period: 'noon' }),
    sp(6, 20, 124, 'sys', { period: 'evening' }), sp(7, 20, 150, 'sys', { ...BP, period: 'evening' }),
  ];
  const g = chartGeometry({ ...size, ...span7, periodShapes: true, points: pts });
  assert.deepEqual(g.points.map((p) => p.fill), ['solid', 'hollow', 'hollow', 'hollow']);
  assert.deepEqual(g.points.map((p) => p.shape), ['circle', 'circle', 'circle', 'triangle']);
  const off = chartGeometry({ ...size, ...span7, points: pts });
  assert.ok(off.points.every((p) => p.fill === 'solid'), '不区分时段时全部实心');
  const agg = chartGeometry({ ...size, ...span30, periodShapes: true, aggregate: 'day', points: pts });
  assert.ok(agg.points.every((p) => p.fill === 'solid'), '聚合时全部实心');
});

test('T-CHART-24 文字摘要：按记录计次数，收缩压舒张压分别给出范围', () => {
  const pts = [];
  const sysV = [118, 146, 130, 125, 122, 128, 135, 120, 126, 132, 124, 129];
  const diaV = [70, 92, 91, 80, 78, 76, 84, 72, 79, 82, 75, 77];
  sysV.forEach((v, i) => {
    pts.push(sp(i + 1, 8, v, 'sys', { ...BP, rid: `r${i}` }));
    pts.push(sp(i + 1, 8, diaV[i], 'dia', { ...DIA, rid: `r${i}` }));
  });
  assert.equal(trendSummary({ points: pts, labels: { sys: '收缩压', dia: '舒张压' }, unit: 'mmHg', decimals: 0 }),
    '共 12 次 · 收缩压 118–146 · 舒张压 70–92 mmHg · 2 次超出提示范围');
});

test('T-CHART-24 文字摘要：单字段、单个值、无超出、强制标记', () => {
  const hr = [sp(1, 8, 48, 'hr', { ...HR, rid: 'a' }), sp(2, 8, 80, 'hr', { ...HR, rid: 'b' }), sp(3, 8, 70, 'hr', { ...HR, rid: 'c' })];
  assert.equal(trendSummary({ points: hr, unit: '次/分', decimals: 0 }), '共 3 次 · 48–80 次/分 · 1 次超出提示范围');
  const temp = [sp(1, 8, 36.6, 'temp', { flagAbove: 37.3, flagBelow: 35.5, rid: 'a' })];
  assert.equal(trendSummary({ points: temp, unit: '℃', decimals: 1 }), '共 1 次 · 36.6 ℃ · 均未超出提示范围');
  const wt = [sp(1, 8, 61.2, 'weight', { rid: 'a', flag: false }), sp(2, 8, 62, 'weight', { rid: 'b', flag: true })];
  assert.equal(trendSummary({ points: wt, unit: 'kg', decimals: 1 }), '共 2 次 · 61.2–62.0 kg · 1 次超出提示范围');
  assert.equal(trendSummary({ points: [], unit: 'kg', decimals: 1 }), '');
});

const wrec = (d, weight, h = 8) => ({ id: `w${d}-${h}`, measuredAt: at(d, h), weight });

test('T-CHART-30 体重提醒线：线值 = 3 天基准 + wt.gain3d；达到阈值的点标记；无基准的点无线', () => {
  const recs = [wrec(5, 60.0), wrec(6, 61.0), wrec(8, 61.6), { id: 'x', measuredAt: at(7), weight: null }];
  const r = weightReminder(recs, 1.5);
  assert.equal(r.get('w5-8').line, null);
  assert.equal(r.get('w5-8').flag, false);
  assert.equal(r.get('w6-8').line, 61.5);
  assert.equal(r.get('w6-8').flag, false);
  assert.equal(r.get('w8-8').line, 61.5);
  assert.equal(r.get('w8-8').delta, 1.6);
  assert.equal(r.get('w8-8').flag, true);
  assert.equal(r.has('x'), false, '无体重的记录不输出');
  const f = weightReminder([wrec(7, 60.1000000001), wrec(9, 61.6)], 1.5);
  assert.equal(f.get('w9-8').flag, true, '1.4999… 四舍五入为 1.5');
});

test('T-CHART-30 体重提醒线与 weightChange 逐点一致（随机 300 条）', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const recs = [];
  for (let i = 0; i < 300; i += 1) {
    const t = new Date(2026, 9, 1).getTime() + Math.floor(rand() * 60 * 86_400_000);
    recs.push({ id: `r${i}`, measuredAt: toLocalIso(new Date(t - (t % 60000))), weight: Math.round((58 + rand() * 6) * 10) / 10 });
  }
  const r = weightReminder(recs, 1.5);
  for (const rec of recs) {
    const { delta, min } = weightChange(recs, 3, rec.measuredAt, rec.weight);
    const got = r.get(rec.id);
    assert.equal(got.delta, delta, rec.id);
    assert.equal(got.line, min == null ? null : Math.round((min + 1.5) * 10) / 10, rec.id);
  }
});

test('T-CHART-30 提醒线几何：计入 Y 范围，随折线断开，每段末点向右延伸 12', () => {
  const pts = [
    sp(5, 8, 60.0, 'weight', { step: null }),
    sp(6, 8, 61.0, 'weight', { step: 61.5 }),
    sp(8, 8, 61.6, 'weight', { step: 63.5, flag: true }),
  ];
  const g = chartGeometry({ ...size, ...span7, minSpan: 2.0, points: pts });
  assert.ok(g.yMax > 63.5, `yMax=${g.yMax} 应包含提醒线 63.5`);
  assert.equal(g.stepLines.length, 2, '12-05 无基准；12-06、12-08 各一段');
  for (const s of g.stepLines) assert.ok(Math.abs(s.x2 - s.x1 - 12) < 1e-9, '末点延伸 12');
  assert.equal(g.points[2].shape, 'triangle', '强制标记为 ▲');
  const agg = chartGeometry({ ...size, ...span30, minSpan: 2.0, aggregate: 'day', points: pts });
  assert.deepEqual(agg.stepLines, [], '聚合时不画提醒线');
});

test('T-CHART-30 同一段内提醒线从该点延伸到下一点', () => {
  const pts = [sp(6, 8, 61.0, 'weight', { step: 61.5 }), sp(6, 20, 61.2, 'weight', { step: 61.5 })];
  const g = chartGeometry({ ...size, ...span7, points: pts });
  assert.equal(g.stepLines[0].x2, g.points[1].x);
});
