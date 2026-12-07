import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayPeriods, statusAlerts } from '../../tavr/js/core/status.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const NOW = new Date(2026, 11, 7, 15, 0, 0);
const hoursAgo = (h) => toLocalIso(new Date(NOW.getTime() - h * 3600_000));
const rec = (measuredAt, over = {}) => ({ id: measuredAt, measuredAt, period: 'morning', alerts: [], ...over });

test('T-STAT-01 今天有早上记录、无晚上记录 → 早 true，午 false，晚 false', () => {
  const records = [rec(toLocalIso(new Date(2026, 11, 7, 8, 0)))];
  assert.deepEqual(todayPeriods(records, NOW), { morning: true, noon: false, evening: false });
});

test('T-STAT-01 昨天的记录不计入今天', () => {
  const records = [rec(toLocalIso(new Date(2026, 11, 6, 8, 0)))];
  assert.deepEqual(todayPeriods(records, NOW), { morning: false, noon: false, evening: false });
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
