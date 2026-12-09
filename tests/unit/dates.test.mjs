import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  periodOf,
  localDateKey,
  toLocalIso,
  formatLocalDateTime,
  shiftDateKey,
  calendarDaysBetween,
  postOpDay,
  ageOf,
  toInputValue,
} from '../../tavr/js/core/dates.js';

import { onboardingDue, postOpLine } from '../../tavr/js/core/onboarding.js';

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

test('T-DATE-03 术后天数：手术当天 0；次日 1；跨月、跨年正确；未设置返回 null', () => {
  assert.equal(postOpDay('2026-11-20', '2026-11-20'), 0);
  assert.equal(postOpDay('2026-11-20', '2026-11-21'), 1);
  assert.equal(postOpDay('2026-11-30', '2026-12-01'), 1);
  assert.equal(postOpDay('2026-12-31', '2027-01-01'), 1);
  assert.equal(postOpDay(null, '2026-12-07'), null);
});

test('T-DATE-04 年龄：出生年份 1948、当前 2026 → 78；未设置返回 null', () => {
  assert.equal(ageOf(1948, 2026), 78);
  assert.equal(ageOf(null, 2026), null);
});

test('T-DATE-05 日期差按本地自然日：23:59 与次日 00:01 相差 1 天', () => {
  const a = toLocalIso(new Date(2026, 11, 7, 23, 59));
  const b = toLocalIso(new Date(2026, 11, 8, 0, 1));
  assert.equal(calendarDaysBetween(a, b), 1);
});

test('T-DATE-06 报告分组：2026-12-08 02:30 归入 12-08，时段仍为晚', () => {
  const iso = toLocalIso(new Date(2026, 11, 8, 2, 30));
  assert.equal(localDateKey(iso), '2026-12-08');
  assert.equal(periodOf(new Date(iso)), 'evening');
});

test('shiftDateKey 跨月、跨年、向前回退', () => {
  assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDateKey('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDateKey('2026-12-07', -3), '2026-12-04');
});

test('T-DATE-03 术后天数用于录入页：未设置手术日期 → null（不显示）', () => {
  assert.equal(postOpDay(null, '2026-12-08'), null);
});


test('首次引导卡：从未关闭过 → 显示；点过 [以后再说] 或 [去填写] 后 → 不再显示', () => {
  assert.equal(onboardingDue({ seenAt: null }), true);
  assert.equal(onboardingDue({ seenAt: '2026-12-08T09:00:00+08:00' }), false);
});

test('首次引导卡：已填写手术日期时不需要提示', () => {
  assert.equal(onboardingDue({ seenAt: null, surgeryDate: '2026-11-20' }), false);
});

test('术后天数行：未设置 → null；设置后 → "术后第 N 天"（手术当天为第 0 天）', () => {
  const today = new Date(2026, 11, 8, 9, 0);
  assert.equal(postOpLine({ surgeryDate: null, today }), null);
  assert.equal(postOpLine({ surgeryDate: '2026-11-20', today }), '术后第 18 天');
  assert.equal(postOpLine({ surgeryDate: '2026-12-08', today }), '术后第 0 天');
});

test('T-DATE-07 toInputValue 输出本地 YYYY-MM-DDTHH:mm（datetime-local 预填），不含秒', () => {
  assert.equal(toInputValue(new Date(2026, 11, 9, 8, 15, 42)), '2026-12-09T08:15');
  assert.equal(toInputValue(new Date(2027, 0, 3, 0, 5, 0)), '2027-01-03T00:05');
});
