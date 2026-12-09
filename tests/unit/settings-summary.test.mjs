import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settingsSummaries, patientOpenByDefault } from '../../tavr/js/core/settings-summary.js';
import { defaultSettings } from '../../tavr/js/core/settings.js';

const TODAY = new Date(2026, 11, 9, 10, 0, 0);

test('T-MODEL-23 默认设置的摘要：字号大、未填手术日期、无药、17 项医嘱 0 项、尚未备份', () => {
  const s = settingsSummaries({ settings: defaultSettings(), recordCount: 0, lastBackupAt: null, version: '0.7.7', today: TODAY });
  assert.deepEqual(s, {
    font: '大',
    patient: '尚未填写手术日期',
    meds: '尚未添加',
    thresholds: '17 项 · 医嘱 0 项',
    backup: '共 0 条 · 尚未备份',
    about: '版本 0.7.7',
  });
});

test('T-MODEL-23 已填信息的摘要：手术日期与术后天数、用药数、医嘱项数、上次备份日期', () => {
  const st = defaultSettings();
  st.ui.fontScale = 'xlarge';
  st.patient.surgeryDate = '2026-11-20';
  st.medications = [{ id: 'a', name: '虚构药甲', dosage: '' }, { id: 'b', name: '虚构药乙', dosage: '' }, { id: 'c', name: '虚构药丙', dosage: '' }];
  st.thresholds['hr.low'].source = 'doctor';
  st.thresholds['bp.sysHigh'].source = 'doctor';
  const s = settingsSummaries({
    settings: st,
    recordCount: 86,
    lastBackupAt: new Date(2026, 11, 5, 21, 30).toISOString(),
    version: '0.7.7',
    today: TODAY,
  });
  assert.equal(s.font, '特大');
  assert.equal(s.patient, '手术 2026-11-20 · 术后第 19 天');
  assert.equal(s.meds, '3 种药');
  assert.equal(s.thresholds, '17 项 · 医嘱 2 项');
  assert.equal(s.backup, '共 86 条 · 上次备份 12-05');
});

test('T-MODEL-23 字号标准 → "标准"', () => {
  const st = defaultSettings();
  st.ui.fontScale = 'normal';
  assert.equal(settingsSummaries({ settings: st, recordCount: 0, lastBackupAt: null, version: '1', today: TODAY }).font, '标准');
});

test('T-MODEL-23 患者信息卡：未填手术日期时默认展开，已填时收起', () => {
  const st = defaultSettings();
  assert.equal(patientOpenByDefault(st), true);
  st.patient.surgeryDate = '2026-11-20';
  assert.equal(patientOpenByDefault(st), false);
});
