import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultSettings,
  normalizeSettings,
  validateThresholds,
  thresholdsOnly,
  applyPacemakerSuggestion,
  restoreDefaults,
  THRESHOLD_RANGES,
} from '../../tavr/js/core/settings.js';
import { DEFAULT_THRESHOLDS } from '../../tavr/js/core/thresholds.js';

test('T-MODEL-10 defaultSettings() 包含 02 §5 全部 17 个阈值键，数值正确，来源为 default', () => {
  const s = defaultSettings();
  assert.equal(Object.keys(s.thresholds).length, 17);
  for (const [key, value] of Object.entries(DEFAULT_THRESHOLDS)) {
    assert.deepEqual(s.thresholds[key], { value, source: 'default' }, key);
  }
});

test('T-MODEL-10 defaultSettings() 含患者信息、用药、界面偏好的默认值（03 §3）', () => {
  const s = defaultSettings();
  assert.equal(s.schemaVersion, 1);
  assert.equal(s.patient.name, '');
  assert.equal(s.patient.pacemaker, false);
  assert.equal(s.patient.surgeryDate, null);
  assert.deepEqual(s.medications, []);
  assert.equal(s.ui.fontScale, 'large');
});

test('T-MODEL-11 读取缺少部分阈值键的设置 → 用默认值补齐，其余保持不变', () => {
  const stored = {
    schemaVersion: 1,
    thresholds: { 'hr.low': { value: 55, source: 'doctor' } },
  };
  const s = normalizeSettings(stored);
  assert.deepEqual(s.thresholds['hr.low'], { value: 55, source: 'doctor' });
  assert.deepEqual(s.thresholds['hr.high'], { value: 100, source: 'default' });
  assert.equal(Object.keys(s.thresholds).length, 17);
});

test('T-MODEL-11 normalizeSettings 对 null/undefined 返回完整默认设置', () => {
  assert.deepEqual(normalizeSettings(undefined), defaultSettings());
});

test('T-MODEL-12 一致性约束：hr.urgentLow < hr.low < hr.high < hr.veryHigh；违反时指出字段', () => {
  const s = defaultSettings();
  assert.deepEqual(validateThresholds(thresholdsOnly(s)).errors, {});
  const bad = { ...thresholdsOnly(s), 'hr.low': 40 }; // hr.low ≤ hr.urgentLow
  const r = validateThresholds(bad);
  assert.equal(r.ok, false);
  assert.ok(r.errors['hr.low'] || r.errors['hr.urgentLow']);
});

test('T-MODEL-12 一致性约束：bp.sysLow < bp.sysHigh < bp.sysVeryHigh；bp.diaHigh < bp.diaVeryHigh', () => {
  const base = thresholdsOnly(defaultSettings());
  assert.equal(validateThresholds({ ...base, 'bp.sysHigh': 80 }).ok, false);
  assert.equal(validateThresholds({ ...base, 'bp.diaHigh': 110 }).ok, false);
});

test('T-MODEL-12 一致性约束：temp.low < temp.notice < temp.contact < temp.urgent', () => {
  const base = thresholdsOnly(defaultSettings());
  assert.equal(validateThresholds({ ...base, 'temp.contact': 37.0 }).ok, false);
});

test('T-MODEL-12 一致性约束：wt.gain3d ≤ wt.gain7d', () => {
  const base = thresholdsOnly(defaultSettings());
  assert.equal(validateThresholds({ ...base, 'wt.gain3d': 3.0 }).ok, false);
  assert.equal(validateThresholds({ ...base, 'wt.gain3d': 2.5 }).ok, true, '等于时通过');
});

test('T-MODEL-13 阈值超出可调范围 → 失败（02 §5 表格）', () => {
  const base = thresholdsOnly(defaultSettings());
  assert.equal(THRESHOLD_RANGES['hr.low'].min, 35);
  assert.equal(THRESHOLD_RANGES['hr.low'].max, 80);
  assert.ok(validateThresholds({ ...base, 'hr.low': 34 }).errors['hr.low']);
  assert.ok(validateThresholds({ ...base, 'hr.low': 81 }).errors['hr.low']);
  // 范围边界独立于顺序约束：同时把紧急下限降到可调范围内的 30，使 hr.low=35 仅受范围约束
  const lowered = { ...base, 'hr.urgentLow': 30 };
  assert.equal(validateThresholds({ ...lowered, 'hr.low': 35 }).errors['hr.low'], undefined);
});

test('T-MODEL-22 一键应用起搏器建议：hr.low 变为 L−5，source 保持原值（default 仍为 default）', () => {
  const s = defaultSettings();
  s.patient.pacemaker = true;
  s.patient.pacemakerLowerRate = 55;
  const next = applyPacemakerSuggestion(s);
  assert.equal(next.thresholds['hr.low'].value, 50);
  assert.equal(next.thresholds['hr.low'].source, 'default');
});

test('T-MODEL-22 一键应用不改变 source=doctor 的来源（仍为医嘱）', () => {
  const s = defaultSettings();
  s.patient.pacemaker = true;
  s.patient.pacemakerLowerRate = 55;
  s.thresholds['hr.low'] = { value: 52, source: 'doctor' };
  const next = applyPacemakerSuggestion(s);
  assert.equal(next.thresholds['hr.low'].value, 50);
  assert.equal(next.thresholds['hr.low'].source, 'doctor');
});

test('T-MODEL-22 未装起搏器或未填下限 → 不做建议，设置不变', () => {
  const s = defaultSettings();
  assert.deepEqual(applyPacemakerSuggestion(s), s);
});

test('FR-ALERT-05 恢复默认：数值与来源都回到默认', () => {
  const s = defaultSettings();
  s.thresholds['hr.low'] = { value: 55, source: 'doctor' };
  const r = restoreDefaults(s);
  assert.deepEqual(r.thresholds['hr.low'], { value: 50, source: 'default' });
});

test('thresholdsOnly 只取数值，供规则引擎使用（不含 source）', () => {
  const t = thresholdsOnly(defaultSettings());
  assert.equal(t['hr.low'], 50);
  assert.equal(typeof t['hr.low'], 'number');
});

test('T-MODEL-12 回归：hr.low=35 在范围内，但与默认紧急下限 40 冲突 → 仍被顺序约束拒绝', () => {
  const base = thresholdsOnly(defaultSettings());
  const r = validateThresholds({ ...base, 'hr.low': 35 });
  assert.equal(r.ok, false);
  assert.ok(r.errors['hr.low']);
});

test('T-MODEL-24 界面字号档非法或缺失时回退为"大"；合法值保留（FR-SET-04）', () => {
  assert.equal(normalizeSettings({ ui: { fontScale: 'huge' } }).ui.fontScale, 'large');
  assert.equal(normalizeSettings({ ui: { fontScale: undefined } }).ui.fontScale, 'large');
  assert.equal(normalizeSettings({ ui: { fontScale: 'normal' } }).ui.fontScale, 'normal');
  assert.equal(normalizeSettings({ ui: { fontScale: 'xlarge' } }).ui.fontScale, 'xlarge');
});
