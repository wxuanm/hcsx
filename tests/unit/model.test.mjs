import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validate,
  normalizeInput,
  parseNumberField,
  buildRecord,
  SYS_RANGE,
} from '../../tavr/js/core/model.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const NOW = new Date(2026, 11, 7, 8, 0, 0);

test('T-MODEL-01 全部指标为空且无症状 → 校验失败', () => {
  const r = validate({ sys: null });
  assert.equal(r.ok, false);
  assert.ok(r.errors.form);
});

test('T-MODEL-02 只填一项指标（仅体温）→ 通过；只勾一个症状 → 通过', () => {
  assert.equal(validate({ temp: 36.6 }).ok, true);
  assert.equal(validate({ symptoms: ['dizziness'] }).ok, true);
});

test('T-MODEL-03 收缩压合理范围边界：50 与 260 通过；49 与 261 需二次确认', () => {
  assert.equal(SYS_RANGE.min, 50);
  assert.equal(SYS_RANGE.max, 260);
  for (const sys of [50, 120, 260]) {
    const r = validate({ sys });
    assert.equal(r.ok, true, `sys=${sys}`);
    assert.deepEqual(r.needsConfirmation, [], `sys=${sys}`);
  }
  for (const sys of [49, 261]) {
    assert.deepEqual(validate({ sys }).needsConfirmation, ['sys'], `sys=${sys}`);
  }
});

test('T-MODEL-03 其余字段边界：心率 20/250，体重 20.0/250.0，体温 33.0/43.0', () => {
  for (const r of [
    validate({ hr: 20 }), validate({ hr: 250 }),
    validate({ weight: 20 }), validate({ weight: 250 }),
    validate({ temp: 33 }), validate({ temp: 43 }),
  ]) {
    assert.equal(r.ok, true);
    assert.deepEqual(r.needsConfirmation, []);
  }
  assert.deepEqual(validate({ hr: 19 }).needsConfirmation, ['hr']);
  assert.deepEqual(validate({ hr: 251 }).needsConfirmation, ['hr']);
  assert.deepEqual(validate({ weight: 19.9 }).needsConfirmation, ['weight']);
  assert.deepEqual(validate({ weight: 250.1 }).needsConfirmation, ['weight']);
  assert.deepEqual(validate({ temp: 32.9 }).needsConfirmation, ['temp']);
  assert.deepEqual(validate({ temp: 43.1 }).needsConfirmation, ['temp']);
});

test('T-MODEL-04 血压 sys ≤ dia 失败；sys > dia 通过', () => {
  const bad = validate({ sys: 90, dia: 90 });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.dia);
  assert.equal(validate({ sys: 120, dia: 80 }).ok, true);
});

test('T-MODEL-04 收缩压非整数或非数字 → 硬性错误', () => {
  assert.equal(validate({ sys: 120.5 }).ok, false);
  assert.ok(validate({ sys: 120.5 }).errors.sys);
  assert.equal(validate({ sys: 'abc' }).ok, false);
});

test('T-MODEL-05 测量时间晚于当前 5 分钟内通过，超过 5 分钟失败', () => {
  const ok = toLocalIso(new Date(2026, 11, 7, 8, 5));
  const bad = toLocalIso(new Date(2026, 11, 7, 8, 6));
  assert.equal(validate({ sys: 120, measuredAt: ok }, { now: NOW }).ok, true);
  assert.ok(validate({ sys: 120, measuredAt: bad }, { now: NOW }).errors.measuredAt);
});

test('T-MODEL-06 全角数字与全角小数点规范化（３６．５ → 36.5）', () => {
  assert.equal(parseNumberField('１２０'), 120);
  assert.equal(parseNumberField(' 118 '), 118);
  assert.equal(parseNumberField(''), null);
  assert.equal(parseNumberField(undefined), null);
  assert.equal(normalizeInput({ temp: '３６．５' }).temp, 36.5);
  assert.equal(normalizeInput({ weight: '６１．４' }).weight, 61.4);
});

test('T-MODEL-07 小数超过 1 位四舍五入（61.45 → 61.5，36.04 → 36.0）', () => {
  assert.equal(normalizeInput({ weight: '61.45' }).weight, 61.5);
  assert.equal(normalizeInput({ temp: '36.04' }).temp, 36);
});

test('T-MODEL-07 整数字段输入小数失败', () => {
  assert.equal(validate(normalizeInput({ hr: '72.5' })).ok, false);
  assert.equal(validate(normalizeInput({ sys: '120.5' })).ok, false);
});

test('T-MODEL-08 未知症状代码、重复症状 → 失败', () => {
  assert.equal(validate({ symptoms: ['foo'] }).ok, false);
  assert.equal(validate({ symptoms: ['dizziness', 'dizziness'] }).ok, false);
});

test('T-MODEL-09 备注超过 500 字、其他症状描述超过 100 字 → 失败', () => {
  assert.equal(validate({ sys: 120, note: 'a'.repeat(500) }).ok, true);
  assert.equal(validate({ sys: 120, note: 'a'.repeat(501) }).ok, false);
  assert.equal(validate({ symptoms: ['other'], symptomOther: 'a'.repeat(100) }).ok, true);
  assert.equal(validate({ symptoms: ['other'], symptomOther: 'a'.repeat(101) }).ok, false);
});

test('T-MODEL-15 仅 none（无指标）→ 通过；指标与症状均空 → 失败', () => {
  assert.equal(validate({ symptoms: ['none'] }).ok, true);
  assert.equal(validate({ symptoms: [] }).ok, false);
});

test('T-MODEL-16 none 与任一其他症状同时存在 → 失败', () => {
  const r = validate({ symptoms: ['none', 'dizziness'] });
  assert.equal(r.ok, false);
  assert.ok(r.errors.symptoms);
});

test('T-MODEL-17 收缩压 300 且未确认 → needsConfirmation 含 sys；确认后可保存', () => {
  assert.deepEqual(validate({ sys: 300 }).needsConfirmation, ['sys']);
  const confirmed = validate({ sys: 300, valueConfirmed: true });
  assert.equal(confirmed.ok, true);
  assert.deepEqual(confirmed.needsConfirmation, []);
});

test('T-MODEL-18 strokeOnsetAt 晚于 measuredAt → 失败；未填 → 通过', () => {
  const measuredAt = toLocalIso(new Date(2026, 11, 7, 8, 0));
  const late = toLocalIso(new Date(2026, 11, 7, 8, 30));
  const early = toLocalIso(new Date(2026, 11, 7, 7, 30));
  assert.ok(validate({ symptoms: ['stroke_signs'], measuredAt, strokeOnsetAt: late }, { now: NOW }).errors.strokeOnsetAt);
  assert.equal(validate({ symptoms: ['stroke_signs'], measuredAt, strokeOnsetAt: early }, { now: NOW }).ok, true);
  assert.equal(validate({ symptoms: ['stroke_signs'], measuredAt, strokeOnsetAt: null }, { now: NOW }).ok, true);
});

test('buildRecord 生成符合 03 §2.1 的记录；时段与时间由注入的 now 决定', () => {
  const now = new Date(2026, 11, 7, 8, 15, 0);
  const rec = buildRecord({ sys: 132 }, { now, id: 'rec-1' });
  assert.equal(rec.id, 'rec-1');
  assert.equal(rec.sys, 132);
  assert.equal(rec.period, 'morning');
  assert.equal(rec.recorder, 'patient');
  assert.deepEqual(rec.symptoms, []);
  assert.equal(rec.dia, null);
  assert.equal(rec.hr, null);
  assert.equal(rec.lastRevision, null);
  assert.equal(rec.valueConfirmed, false);
  assert.equal(rec.strokeOnsetAt, null);
  assert.equal(rec.createdAt, rec.updatedAt);
  assert.match(rec.measuredAt, /^2026-12-07T08:15:00/);
});

test('buildRecord：只有勾选卒中表现时保留 strokeOnsetAt；valueConfirmed 仅在确有超范围值时为 true', () => {
  const now = new Date(2026, 11, 7, 8, 0);
  const onset = toLocalIso(new Date(2026, 11, 7, 7, 30));
  assert.equal(buildRecord({ symptoms: ['dizziness'], strokeOnsetAt: onset }, { now, id: 'a' }).strokeOnsetAt, null);
  assert.equal(buildRecord({ symptoms: ['stroke_signs'], strokeOnsetAt: onset }, { now, id: 'b' }).strokeOnsetAt, onset);
  assert.equal(buildRecord({ sys: 120, valueConfirmed: true }, { now, id: 'c' }).valueConfirmed, false);
  assert.equal(buildRecord({ sys: 300, valueConfirmed: true }, { now, id: 'd' }).valueConfirmed, true);
});
