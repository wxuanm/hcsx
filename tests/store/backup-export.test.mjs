import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportBackup } from '../../tavr/js/store/backup-export.js';
import { decryptBackup } from '../../tavr/js/core/backup.js';
import { defaultSettings } from '../../tavr/js/core/settings.js';

// 虚构测试数据
const PW = 'test-pass-123';
const fakeRecords = (list) => ({ listAll: async () => list });
const fakeMeta = () => ({ markBackedUp: async () => {} });

test('T-BACKUP-15 导出的备份包含当前设置（FR-BACKUP-01，03 §7）：字号、患者信息、用药均随备份保存', async () => {
  const settings = {
    ...defaultSettings(),
    patient: { ...defaultSettings().patient, name: '测试患者甲', surgeryDate: '2026-11-20' },
    medications: [{ id: 'm1', name: '阿司匹林', dosage: '100mg 每日1次' }],
    ui: { fontScale: 'xlarge', lastRecorder: 'patient' },
  };
  const result = await exportBackup({
    pw: PW,
    pw2: PW,
    records: fakeRecords([]),
    meta: fakeMeta(),
    settings,
    now: () => new Date('2026-12-10T10:00:00+08:00'),
  });
  assert.equal(result.ok, true);
  const payload = await decryptBackup(JSON.parse(await result.blob.text()), PW);
  assert.equal(payload.settings.ui.fontScale, 'xlarge');
  assert.equal(payload.settings.patient.name, '测试患者甲');
  assert.equal(payload.settings.medications.length, 1);
});
