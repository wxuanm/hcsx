import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inRange,
  metricStats,
  periodStats,
  coverage,
  symptomCounts,
  attentionEvents,
  rangeFor,
  thresholdLines,
} from '../../tavr/js/core/stats.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const at = (d, h = 8, m = 0) => toLocalIso(new Date(2026, 11, d, h, m));
const rec = (d, extra = {}, h = 8) => ({
  id: `r-${d}-${h}-${Object.keys(extra).join('')}`,
  measuredAt: at(d, h),
  period: h < 12 ? 'morning' : h < 18 ? 'noon' : 'evening',
  sys: null, dia: null, hr: null, weight: null, temp: null,
  symptoms: [], alerts: [], ...extra,
});

test('T-STATS-01 次数、平均（1 位小数）、最高及日期、最低及日期', () => {
  const rs = [rec(1, { sys: 120 }), rec(2, { sys: 130 }), rec(3, { sys: 150 }), rec(4, { sys: 110 })];
  const s = metricStats(rs, 'sys');
  assert.equal(s.count, 4);
  assert.equal(s.mean, 127.5);
  assert.deepEqual(s.max, { value: 150, date: '2026-12-03' });
  assert.deepEqual(s.min, { value: 110, date: '2026-12-04' });
});

test('T-STATS-01 平均保留 1 位小数（四舍五入）', () => {
  const s = metricStats([rec(1, { hr: 70 }), rec(2, { hr: 71 }), rec(3, { hr: 71 })], 'hr');
  assert.equal(s.mean, 70.7);
});

test('T-STATS-02 某指标无数据 → 次数 0，其余为 null', () => {
  assert.deepEqual(metricStats([rec(1, { sys: 120 })], 'temp'), { count: 0, mean: null, max: null, min: null, over: 0 });
});

test('T-STATS-03 超阈值次数按记录保存时的预警计算（使用 alerts，而非当前阈值）', () => {
  // 记录保存时的预警显示超出（AR-BP-03）；即使当前阈值已经放宽，仍计为超出
  const saved = rec(1, { sys: 150, alerts: [{ ruleId: 'AR-BP-03', level: 'notice', metric: 'bp' }] });
  const normal = rec(2, { sys: 150, alerts: [] });
  const s = metricStats([saved, normal], 'sys', { metric: 'bp' });
  assert.equal(s.over, 1);
});

test('T-STATS-13 次数按记录条数计算（同一天两条算两次）', () => {
  const s = metricStats([rec(1, { hr: 70 }, 8), rec(1, { hr: 72 }, 20)], 'hr');
  assert.equal(s.count, 2);
});

test('T-STATS-04 时间范围：起止日期包含边界（本地日期），调用模块的 inRange', () => {
  const range = { from: '2026-12-01', to: '2026-12-05', label: 'test' };
  const rs = [
    rec(1, { sys: 1 }, 0),   // 起始日 00:xx 本地时间 → 包含
    rec(5, { sys: 5 }, 23),  // 结束日 23:xx 本地时间 → 包含（边界）
    rec(6, { sys: 6 }, 0),   // 结束后一天 → 排除
    rec(11, { sys: 11 }, 8), // 远在范围外 → 排除
  ];
  assert.deepEqual(inRange(rs, range).map((r) => r.sys), [1, 5]);
});

test('T-STATS-05 默认范围：有上次复诊日 → 从复诊日到今天；无 → 最近 30 天', () => {
  const today = new Date(2026, 11, 8, 12, 0);
  const withVisit = rangeFor({ lastVisitDate: '2026-11-20', today });
  assert.deepEqual(withVisit, { from: '2026-11-20', to: '2026-12-08', label: '上次复诊日至今' });
  const noVisit = rangeFor({ lastVisitDate: null, today });
  // 2026-12-08 往前推 30 天 = 2026-11-08（已用独立计算核对）
  assert.equal(noVisit.from, '2026-11-08');
  assert.equal(noVisit.to, '2026-12-08');
});

test('T-STATS-06 需关注事件：按时间倒序，包含预警与症状，other 症状显示其描述', () => {
  const rs = [
    rec(1, { alerts: [{ ruleId: 'AR-HR-02', level: 'contact', metric: 'hr', message: 'x' }] }),
    rec(3, { symptoms: ['other'], symptomOther: '腿抽筋' }),
  ];
  const ev = attentionEvents(rs);
  assert.equal(ev[0].date, '2026-12-03', '倒序');
  assert.ok(ev[0].text.includes('腿抽筋'));
  assert.equal(ev[1].date, '2026-12-01');
});

test('T-STATS-08 血压、心率按早 / 午 / 晚分行统计；某时段无记录 → 次数 0，其余 null', () => {
  const rs = [rec(1, { hr: 60 }, 7), rec(2, { hr: 90 }, 7), rec(2, { hr: 100 }, 19)];
  const m = periodStats(rs, 'hr');
  assert.equal(m.morning.count, 2);
  assert.equal(m.noon.count, 0);
  assert.equal(m.noon.mean, null);
  assert.equal(m.evening.count, 1);
});

test('T-STATS-09 数据覆盖：区间 17 天、有记录 15 天 → 缺测 2 天，缺测日期列表正确', () => {
  // 区间 2026-11-21 … 2026-12-07 共 17 天；缺测 12-01 与 12-05
  const have = new Set(['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-06', '2026-12-07']);
  const rs = [...have].map((k) => ({ measuredAt: `${k}T08:00:00+08:00`, alerts: [], symptoms: [] }));
  const c = coverage(rs, { from: '2026-11-21', to: '2026-12-07' });
  assert.equal(c.totalDays, 17);
  assert.equal(c.recordedDays, 15);
  assert.deepEqual(c.missingDates, ['2026-12-01', '2026-12-05']);
});

test('T-STATS-10 症状统计："今日无以上不适"、"未询问"、各症状分开计数；未询问不计入无不适', () => {
  const rs = [
    rec(1, { symptoms: ['none'] }),
    rec(2, { symptoms: [] }),
    rec(3, { symptoms: ['dizziness', 'edema'] }),
    rec(4, { symptoms: ['dizziness'] }),
  ];
  const c = symptomCounts(rs);
  assert.equal(c.none, 1);
  assert.equal(c.unasked, 1);
  assert.equal(c.dizziness, 2);
  assert.equal(c.edema, 1);
});

test('T-STATS-11 需关注事件列表不含 none 与"未询问"记录', () => {
  const rs = [rec(1, { symptoms: ['none'] }), rec(2, { symptoms: [] }), rec(3, { symptoms: ['edema'] })];
  const ev = attentionEvents(rs);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].date, '2026-12-03');
});

test('T-STATS-12 判定阈值清单：列出本期使用的阈值数值与来源；记录快照与当前阈值不同时以快照为准', () => {
  const snapshot = { 'hr.low': 50 };
  const current = { 'hr.low': { value: 55, source: 'doctor' } };
  const lines = thresholdLines({ records: [rec(1, { thresholdsSnapshot: snapshot })], currentSettings: { thresholds: current } });
  const hrLow = lines.find((l) => l.key === 'hr.low');
  assert.equal(hrLow.value, 50, '采用记录快照');
});

test('T-DATE-06（统计分组）02:30 的记录归入其自然日', () => {
  const rs = [{ measuredAt: at(8, 2, 30), alerts: [], symptoms: [] }];
  const c = coverage(rs, { from: '2026-12-07', to: '2026-12-08' });
  assert.equal(c.recordedDays, 1);
  assert.deepEqual(c.missingDates, ['2026-12-07']);
});

test('T-STATS-07 1 万条记录统计耗时 < 200ms', () => {
  const big = Array.from({ length: 10_000 }, (_, i) => ({
    id: `b${i}`,
    measuredAt: toLocalIso(new Date(2026, 0, 1, 8, 0, i)),
    period: 'morning',
    sys: 100 + (i % 60),
    dia: 70,
    hr: 60 + (i % 40),
    weight: null,
    temp: null,
    symptoms: [],
    alerts: [],
  }));
  const t0 = performance.now();
  metricStats(big, 'sys');
  metricStats(big, 'hr');
  periodStats(big, 'hr');
  const ms = performance.now() - t0;
  assert.ok(ms < 200, `耗时 ${ms.toFixed(1)}ms`);
});

test('T-STATS-14 需关注事件中的症状显示中文名称，不输出症状代码', () => {
  const rs = [
    rec(1, { symptoms: ['stroke_signs'] }),
    rec(2, { symptoms: ['chest_pain', 'dizziness'] }),
    rec(3, { symptoms: ['other'], symptomOther: '腿抽筋' }),
    rec(4, { symptoms: ['other'] }),
  ];
  const texts = attentionEvents(rs).map((e) => e.text);
  assert.deepEqual(texts, [
    '症状：其他',
    '症状：其他（腿抽筋）',
    '症状：胸痛/胸闷、头晕/眼前发黑',
    '症状：肢体无力/口歪/说话不清',
  ]);
  for (const t of texts) assert.doesNotMatch(t, /[a-z_]{3,}/, `不应含症状代码：${t}`);
});
