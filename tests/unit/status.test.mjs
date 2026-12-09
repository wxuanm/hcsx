import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodCounts, periodOptionLabel, statusAlerts } from '../../tavr/js/core/status.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const NOW = new Date(2026, 11, 7, 15, 0, 0);
const hoursAgo = (h) => toLocalIso(new Date(NOW.getTime() - h * 3600_000));
const rec = (measuredAt, over = {}) => ({ id: measuredAt, measuredAt, period: 'morning', alerts: [], ...over });

test('T-STAT-01 当天 2 条早上记录、无午晚记录 → 早 2，午 0，晚 0', () => {
  const records = [
    rec(toLocalIso(new Date(2026, 11, 7, 8, 0))),
    rec(toLocalIso(new Date(2026, 11, 7, 9, 30))),
  ];
  assert.deepEqual(periodCounts(records, '2026-12-07'), { morning: 2, noon: 0, evening: 0 });
});

test('T-STAT-01 其他日期的记录不计入', () => {
  const records = [rec(toLocalIso(new Date(2026, 11, 6, 8, 0)))];
  assert.deepEqual(periodCounts(records, '2026-12-07'), { morning: 0, noon: 0, evening: 0 });
  assert.deepEqual(periodCounts(records, '2026-12-06'), { morning: 1, noon: 0, evening: 0 });
});

test('T-STAT-01 按记录的 period 计数；无 period 时按测量时间判定', () => {
  const records = [
    rec(toLocalIso(new Date(2026, 11, 7, 20, 0)), { period: 'morning' }),
    rec(toLocalIso(new Date(2026, 11, 7, 13, 0)), { period: undefined }),
  ];
  assert.deepEqual(periodCounts(records, '2026-12-07'), { morning: 1, noon: 1, evening: 0 });
});

test('T-STAT-07 时段选项文字：今天写"今天"，其他日期写"M月D日"', () => {
  assert.equal(periodOptionLabel('morning', 0, '2026-12-07', '2026-12-07'), '早上 · 今天还没记');
  assert.equal(periodOptionLabel('noon', 2, '2026-12-07', '2026-12-07'), '中午 · 今天已记 2 次');
  assert.equal(periodOptionLabel('evening', 1, '2026-12-08', '2026-12-09'), '晚上 · 12月8日已记 1 次');
  assert.equal(periodOptionLabel('evening', 0, '2026-12-08', '2026-12-09'), '晚上 · 12月8日还没记');
});

test('T-STAT-02 最近记录 47 小时前 → 无 AR-STAT-01；48 小时前 → 触发，天数为 2', () => {
  assert.deepEqual(statusAlerts([rec(hoursAgo(47))], NOW).map((a) => a.ruleId), []);
  const a = statusAlerts([rec(hoursAgo(48))], NOW);
  assert.deepEqual(a.map((x) => x.ruleId), ['AR-STAT-01']);
  assert.equal(a[0].level, 'notice');
  assert.ok(a[0].message.includes('已经 2 天没有记录了'));
});

test('T-STAT-03 无任何记录 → 不触发 AR-STAT-01', () => {
  assert.deepEqual(statusAlerts([], NOW), []);
});

test('T-STAT-04 23 小时前有 contact 预警 → AR-STAT-02；25 小时前 → 无；只有 notice → 无', () => {
  const contact = (t) => rec(t, { alerts: [{ level: 'contact', ruleId: 'AR-HR-02' }] });
  const a = statusAlerts([contact(hoursAgo(23))], NOW).filter((x) => x.ruleId === 'AR-STAT-02');
  assert.equal(a.length, 1);
  assert.equal(a[0].level, 'contact');
  assert.equal(statusAlerts([contact(hoursAgo(25))], NOW).some((x) => x.ruleId === 'AR-STAT-02'), false);
  const notice = rec(hoursAgo(23), { alerts: [{ level: 'notice', ruleId: 'AR-HR-04' }] });
  assert.equal(statusAlerts([notice], NOW).some((x) => x.ruleId === 'AR-STAT-02'), false);
});

test('T-STAT-06 AR-STAT-02 摘要用通俗名称，不显示规则编号；同名称去重', () => {
  const r1 = rec(hoursAgo(2), { alerts: [{ level: 'contact', ruleId: 'AR-HR-02' }, { level: 'urgent', ruleId: 'AR-SYM-01' }] });
  const a = statusAlerts([r1], NOW).find((x) => x.ruleId === 'AR-STAT-02');
  assert.equal(a.message, '最近 24 小时有需要关注的情况：心率偏低、晕倒。建议查看并按提示处理。');
  assert.equal(a.level, 'urgent');
  assert.equal(/AR-/.test(a.message), false);

  const r2 = rec(hoursAgo(3), { alerts: [{ level: 'contact', ruleId: 'AR-BP-01' }] });
  const r3 = rec(hoursAgo(4), { alerts: [{ level: 'contact', ruleId: 'AR-BP-04' }, { level: 'contact', ruleId: 'AR-SYM-03' }] });
  const b = statusAlerts([r2, r3], NOW).find((x) => x.ruleId === 'AR-STAT-02');
  assert.equal(b.message, '最近 24 小时有需要关注的情况：血压偏高、肢体无力/口歪/说话不清。建议查看并按提示处理。');

  const r4 = rec(hoursAgo(1), { alerts: [{ level: 'contact', ruleId: 'AR-XX-99' }] });
  assert.ok(statusAlerts([r4], NOW).find((x) => x.ruleId === 'AR-STAT-02').message.includes('其他情况'));
});

import { hasRecentRecord } from '../../tavr/js/core/status.js';

test('T-ENTRY-REPEAT 10 分钟内已有记录 → true；刚好 10 分钟 → false（边界）', () => {
  const now = new Date(2026, 11, 7, 9, 0, 0);
  const at = (min) => toLocalIso(new Date(2026, 11, 7, 9, min, 0));
  assert.equal(hasRecentRecord([rec(at(-9))], now), true);
  assert.equal(hasRecentRecord([rec(at(-10))], now), false);
  assert.equal(hasRecentRecord([rec(at(-30))], now), false);
  assert.equal(hasRecentRecord([], now), false);
});

test('T-ENTRY-REPEAT 只看 measuredAt 的时间差，与日期/时段无关', () => {
  const now = new Date(2026, 11, 7, 0, 5, 0);
  const prev = toLocalIso(new Date(2026, 11, 6, 23, 58, 0));
  assert.equal(hasRecentRecord([rec(prev)], now), true);
});
