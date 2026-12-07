import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, parseNumberField, buildRecord, SYS_RANGE } from '../../tavr/js/core/model.js';

test('T-MODEL-03 收缩压合理范围边界：50 与 260 通过；49 与 261 需二次确认', () => {
  assert.equal(SYS_RANGE.min, 50);
  assert.equal(SYS_RANGE.max, 260);
  for (const sys of [50, 120, 260]) {
    const r = validate({ sys });
    assert.equal(r.ok, true, `sys=${sys}`);
    assert.deepEqual(r.needsConfirmation, [], `sys=${sys}`);
  }
  for (const sys of [49, 261]) {
    const r = validate({ sys });
    assert.deepEqual(r.needsConfirmation, ['sys'], `sys=${sys}`);
  }
});

test('T-MODEL-06 全角数字规范化为半角（收缩压）', () => {
  assert.equal(parseNumberField('１２０'), 120);
  assert.equal(parseNumberField(' 118 '), 118);
  assert.equal(parseNumberField(''), null);
  assert.equal(parseNumberField(undefined), null);
});

test('T-MODEL-04 收缩压非整数或非数字 → 硬性错误（不可保存）', () => {
  assert.equal(validate({ sys: 120.5 }).ok, false);
  assert.ok(validate({ sys: 120.5 }).errors.sys);
  assert.equal(validate({ sys: 'abc' }).ok, false);
});

test('T-MODEL-01 收缩压为空 → 校验失败（至少一项指标，FR-ENTRY-01）', () => {
  const r = validate({ sys: null });
  assert.equal(r.ok, false);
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
  assert.equal(rec.createdAt, rec.updatedAt);
  assert.match(rec.measuredAt, /^2026-12-07T08:15:00/);
});
