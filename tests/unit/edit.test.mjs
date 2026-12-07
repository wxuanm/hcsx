import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareEdit } from '../../tavr/js/core/entry.js';
import { DEFAULT_THRESHOLDS as T } from '../../tavr/js/core/thresholds.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const at = (d, h, m = 0) => toLocalIso(new Date(2026, 11, d, h, m));
const EXISTING = {
  id: 'e1',
  measuredAt: at(7, 8, 0),
  period: 'morning',
  sys: 120, dia: 80, hr: 72, weight: null, temp: null,
  symptoms: [], strokeOnsetAt: null, valueConfirmed: false, lastRevision: null,
  symptomOther: '', recorder: 'patient', note: '', alerts: [], thresholdsSnapshot: {},
  createdAt: at(7, 8, 0), updatedAt: at(7, 8, 0),
};
const NOW = new Date(2026, 11, 9, 20, 0); // 编辑发生在两天后的晚上

test('T-STORE-04 编辑不改变 createdAt；未填的测量时间保持原值（不被改成编辑时刻）', () => {
  const r = prepareEdit(EXISTING, { sys: '120', dia: '80', hr: '45' }, { now: NOW, history: [] });
  assert.equal(r.status, 'ok');
  assert.equal(r.record.createdAt, EXISTING.createdAt);
  assert.equal(r.record.measuredAt, EXISTING.measuredAt, '测量时间不得因编辑被改为当前时间');
  assert.equal(r.record.period, 'morning', '时段不得因编辑被改为当前时段');
});

test('T-ALERT-EDIT 编辑心率为 45 → 重新评估预警（AR-HR-02），并写入 lastRevision', () => {
  const r = prepareEdit(EXISTING, { sys: '120', dia: '80', hr: '45' }, { now: NOW, history: [] });
  assert.equal(r.changed, true);
  assert.deepEqual(r.record.alerts.map((a) => a.ruleId), ['AR-HR-02']);
  assert.equal(r.record.lastRevision.hr, 72);
  assert.equal(r.record.updatedAt, toLocalIso(NOW));
});

test('T-MODEL-21 仅保存无变化 → changed=false，记录与预警不变', () => {
  const r = prepareEdit(EXISTING, { sys: '120', dia: '80', hr: '72' }, { now: NOW, history: [] });
  assert.equal(r.changed, false);
  assert.equal(r.record, EXISTING);
});

test('T-MODEL 编辑时超范围未确认 → confirm，不改写记录', () => {
  const r = prepareEdit(EXISTING, { sys: '300', dia: '80', hr: '72' }, { now: NOW, history: [] });
  assert.equal(r.status, 'confirm');
  assert.equal(r.record, undefined);
});

test('T-ALERT-EDIT 编辑时历史中包含自身不会重复计入（T-ALERT-24）', () => {
  const r = prepareEdit(EXISTING, { sys: '120', dia: '80', hr: '72', weight: '61.5' },
    { now: NOW, history: [EXISTING], thresholds: T });
  assert.ok(!r.record.alerts.some((a) => a.ruleId === 'AR-WT-01'));
});

test('T-MODEL-17 编辑超范围未确认 → confirm；用户确认（valueConfirmed）后可保存', () => {
  const pending = prepareEdit(EXISTING, { sys: '300', dia: '80', hr: '72' }, { now: NOW, history: [] });
  assert.equal(pending.status, 'confirm');
  const ok = prepareEdit(EXISTING, { sys: '300', dia: '80', hr: '72', valueConfirmed: true }, { now: NOW, history: [] });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.record.valueConfirmed, true);
  assert.ok(ok.record.alerts.some((a) => a.ruleId === 'AR-BP-01'));
});

test('T-MODEL-17 编辑未超范围时 valueConfirmed 保持 false（不误标）', () => {
  const r = prepareEdit(EXISTING, { sys: '130', dia: '80', hr: '72', valueConfirmed: true }, { now: NOW, history: [] });
  assert.equal(r.record.valueConfirmed, false);
});
