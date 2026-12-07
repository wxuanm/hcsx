import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodOf, localDateKey, toLocalIso, formatLocalDateTime } from '../../tavr/js/core/dates.js';

const IS_SHANGHAI = process.env.TZ === 'Asia/Shanghai';

test('T-DATE-01 时段边界：04:00 早，11:59 早，12:00 午，17:59 午，18:00 晚，03:59 晚', () => {
  const at = (h, m = 0) => new Date(2026, 11, 7, h, m);
  assert.equal(periodOf(at(4)), 'morning');
  assert.equal(periodOf(at(11, 59)), 'morning');
  assert.equal(periodOf(at(12)), 'noon');
  assert.equal(periodOf(at(17, 59)), 'noon');
  assert.equal(periodOf(at(18)), 'evening');
  assert.equal(periodOf(at(3, 59)), 'evening');
});

test('T-DATE-02 localDateKey 按上海时区取日期', { skip: !IS_SHANGHAI }, () => {
  assert.equal(localDateKey('2026-12-07T23:30:00+08:00'), '2026-12-07');
  assert.equal(localDateKey('2026-12-07T16:30:00Z'), '2026-12-08');
});

test('T-DATE-02 localDateKey 按 UTC 时区取日期', { skip: IS_SHANGHAI }, () => {
  assert.equal(localDateKey('2026-12-07T16:30:00Z'), '2026-12-07');
  assert.equal(localDateKey('2026-12-07T23:30:00+08:00'), '2026-12-07');
});

test('T-DATE-02 toLocalIso 输出带本地偏移的 ISO 串，且表示同一时刻', () => {
  const d = new Date(2026, 11, 7, 8, 15, 0);
  const s = toLocalIso(d);
  assert.match(s, /^2026-12-07T08:15:00[+-]\d{2}:\d{2}$/);
  assert.equal(new Date(s).getTime(), d.getTime());
});

test('T-DATE-02 formatLocalDateTime 输出本地 YYYY-MM-DD HH:mm', () => {
  const d = new Date(2026, 11, 7, 8, 5, 0);
  assert.equal(formatLocalDateTime(toLocalIso(d)), '2026-12-07 08:05');
});
