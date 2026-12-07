import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareRecord } from '../../tavr/js/core/entry.js';
import { DEFAULT_THRESHOLDS as T } from '../../tavr/js/core/thresholds.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const NOW = new Date(2026, 11, 7, 8, 0, 0);
const at = (h, m = 0) => toLocalIso(new Date(2026, 11, 7, h, m));
const prep = (raw, history = []) => prepareRecord(raw, { now: NOW, id: 'new-1', history, thresholds: T });

test('保存流程：合法输入 → status ok，记录含预警与阈值快照', () => {
  const r = prep({ sys: '120', dia: '80', hr: '72', weight: '61.4', temp: '36.6', measuredAt: at(8) });
  assert.equal(r.status, 'ok');
  assert.equal(r.record.sys, 120);
  assert.equal(r.record.weight, 61.4);
  assert.deepEqual(r.record.alerts, []);
  assert.deepEqual(r.record.thresholdsSnapshot, { ...T });
});

test('保存流程：空输入 → status invalid，错误在 form', () => {
  const r = prep({});
  assert.equal(r.status, 'invalid');
  assert.ok(r.errors.form);
});

test('保存流程：超出合理范围且未确认 → status confirm，不生成记录', () => {
  const r = prep({ sys: '300' });
  assert.equal(r.status, 'confirm');
  assert.deepEqual(r.needsConfirmation, ['sys']);
  assert.equal(r.record, undefined);
});

test('保存流程：确认后保存，并照常评估预警（300 → AR-BP-01）', () => {
  const r = prep({ sys: '300', valueConfirmed: true });
  assert.equal(r.status, 'ok');
  assert.equal(r.record.valueConfirmed, true);
  assert.ok(r.alerts.some((a) => a.ruleId === 'AR-BP-01'));
});

test('保存流程：硬性错误优先于超范围确认（舒张压不得高于收缩压）', () => {
  const r = prep({ sys: '120', dia: '130' });
  assert.equal(r.status, 'invalid');
  assert.ok(r.errors.dia);
});

test('保存流程：测量时间晚于当前 5 分钟以上 → invalid', () => {
  const r = prep({ sys: '120', measuredAt: at(9) });
  assert.equal(r.status, 'invalid');
  assert.ok(r.errors.measuredAt);
});

test('保存流程：仅勾选卒中表现时保存开始时间；未勾选则丢弃', () => {
  const onset = at(7, 30);
  assert.equal(prep({ symptoms: ['stroke_signs'], strokeOnsetAt: onset, measuredAt: at(8) }).record.strokeOnsetAt, onset);
  assert.equal(prep({ symptoms: ['dizziness'], strokeOnsetAt: onset, measuredAt: at(8) }).record.strokeOnsetAt, null);
  const r = prep({ symptoms: ['stroke_signs'], measuredAt: at(8) });
  assert.deepEqual(r.alerts.map((a) => a.ruleId), ['AR-SYM-03']);
});

test('保存流程：历史记录参与趋势规则（体重 3 天增幅）', () => {
  // 3 天前（12-04）的体重 60.0 作为基准
  const history = [{ id: 'old', measuredAt: toLocalIso(new Date(2026, 11, 4, 8, 0)), weight: 60, symptoms: [], alerts: [] }];
  const r = prep({ weight: '61.5' }, history);
  assert.deepEqual(r.alerts.map((a) => a.ruleId), ['AR-WT-01']);
});
