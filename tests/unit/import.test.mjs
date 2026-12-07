import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  encryptBackup,
  parseBackup,
  previewBackup,
  planImport,
  ERR_BAD,
  ERR_FORMAT,
  ERR_VERSION,
} from '../../tavr/js/core/backup.js';
import { defaultSettings } from '../../tavr/js/core/settings.js';
import { validate } from '../../tavr/js/core/model.js';

// 与录入相同的校验（硬性错误才拒绝；超范围已确认的值视为有效）
const validateRecord = (r) => validate({ ...r, valueConfirmed: r.valueConfirmed }, {});

const PASSWORD = 'test-pass-123';
const rec = (id, measuredAt, sys = 120, updatedAt = measuredAt) => ({
  id, measuredAt, period: 'morning', sys, dia: 80, hr: 70, weight: null, temp: null,
  symptoms: [], strokeOnsetAt: null, valueConfirmed: false, lastRevision: null,
  symptomOther: '', recorder: 'patient', note: '', alerts: [], thresholdsSnapshot: {},
  createdAt: measuredAt, updatedAt,
});
const payload = (records, settings = defaultSettings()) => ({
  schemaVersion: 1,
  exportedAt: '2026-12-07T21:00:00+08:00',
  appVersion: '0.5.0',
  settings,
  records,
});

test('T-BACKUP-05 导入：错误密码 → 统一错误"密码错误或文件已损坏"', async () => {
  const file = await encryptBackup(payload([rec('a', '2026-12-01T08:00:00+08:00')]), PASSWORD);
  await assert.rejects(parseBackup(file, 'wrong-pass-999'), { message: ERR_BAD });
});

test('T-BACKUP-05 导入：篡改密文 1 字节 → 同一错误', async () => {
  const file = await encryptBackup(payload([rec('a', '2026-12-01T08:00:00+08:00')]), PASSWORD);
  const bytes = Buffer.from(file.data, 'base64');
  bytes[bytes.length - 1] ^= 0x01;
  await assert.rejects(parseBackup({ ...file, data: bytes.toString('base64') }, PASSWORD), { message: ERR_BAD });
});

test('T-BACKUP-06 导入：非备份文件 → "不是有效的备份文件"', async () => {
  await assert.rejects(parseBackup({ hello: 'x' }, PASSWORD), { message: ERR_FORMAT });
  await assert.rejects(parseBackup('not json', PASSWORD), { message: ERR_FORMAT });
});

test('T-BACKUP-07 导入：内层 schemaVersion 高于当前 → "请先更新应用后再导入此备份。"', async () => {
  const file = await encryptBackup({ ...payload([]), schemaVersion: 2 }, PASSWORD);
  await assert.rejects(parseBackup(file, PASSWORD), { message: ERR_VERSION });
});

test('T-BACKUP-08 导入：内层某条记录校验失败 → 整体拒绝并报告序号（从 1 开始）', async () => {
  const bad = { ...rec('b', '2026-12-02T08:00:00+08:00'), sys: 120.5 };
  const file = await encryptBackup(payload([rec('a', '2026-12-01T08:00:00+08:00'), bad]), PASSWORD);
  await assert.rejects(parseBackup(file, PASSWORD, validateRecord), (e) => {
    assert.match(e.message, /第 2 条/);
    return true;
  });
});

test('T-BACKUP-09 预览：记录数、最早与最晚测量日期', async () => {
  const file = await encryptBackup(payload([
    rec('a', '2026-11-30T08:00:00+08:00'),
    rec('b', '2026-12-05T20:00:00+08:00'),
    rec('c', '2026-12-02T08:00:00+08:00'),
  ]), PASSWORD);
  const parsed = await parseBackup(file, PASSWORD);
  const p = previewBackup(parsed);
  assert.equal(p.count, 3);
  assert.equal(p.earliest, '2026-11-30');
  assert.equal(p.latest, '2026-12-05');
});

test('T-BACKUP-09 预览：无记录时最早与最晚为 null', async () => {
  const parsed = await parseBackup(await encryptBackup(payload([]), PASSWORD), PASSWORD);
  assert.deepEqual(previewBackup(parsed), { count: 0, earliest: null, latest: null });
});

test('T-BACKUP-10 合并：ID 不同全部保留；ID 相同保留 updatedAt 较新的；返回新增/更新/跳过计数', () => {
  const local = [
    rec('same-newer-local', '2026-12-01T08:00:00+08:00', 120, '2026-12-03T10:00:00+08:00'),
    rec('same-older-local', '2026-12-01T09:00:00+08:00', 121, '2026-12-01T09:00:00+08:00'),
    rec('only-local', '2026-12-01T10:00:00+08:00'),
  ];
  const incoming = [
    rec('same-newer-local', '2026-12-01T08:00:00+08:00', 999, '2026-12-02T10:00:00+08:00'), // 备份较旧 → 跳过
    rec('same-older-local', '2026-12-01T09:00:00+08:00', 130, '2026-12-05T09:00:00+08:00'), // 备份较新 → 更新
    rec('only-incoming', '2026-12-01T11:00:00+08:00'),                                     // 新增
  ];
  const plan = planImport({ mode: 'merge', local, incoming });
  assert.equal(plan.counts.added, 1);
  assert.equal(plan.counts.updated, 1);
  assert.equal(plan.counts.skipped, 1);
  const byId = Object.fromEntries(plan.records.map((r) => [r.id, r]));
  assert.equal(byId['only-local'].sys, 120, 'ID 仅在本机的记录保留');
  assert.equal(byId['only-incoming'].sys, 120, 'ID 仅在备份的记录新增');
  assert.equal(byId['same-newer-local'].sys, 120, '本机较新则保留本机');
  assert.equal(byId['same-older-local'].sys, 130, '备份较新则采用备份');
  assert.equal(plan.records.length, 4);
});

test('T-BACKUP-11 覆盖：结果等于备份内容（不保留本机记录）', () => {
  const local = [rec('local-only', '2026-12-01T08:00:00+08:00')];
  const incoming = [rec('a', '2026-12-02T08:00:00+08:00'), rec('b', '2026-12-03T08:00:00+08:00')];
  const plan = planImport({ mode: 'replace', local, incoming });
  assert.deepEqual(plan.records, incoming);
  assert.equal(plan.counts.added, 2);
});

test('覆盖导入：备份内的设置覆盖本机设置；合并导入：保留本机设置（设计决定，见提交说明）', () => {
  const local = defaultSettings();
  local.patient.name = '本机虚构名';
  const backupSettings = defaultSettings();
  backupSettings.patient.name = '备份虚构名';
  const replace = planImport({ mode: 'replace', local: [], incoming: [], localSettings: local, incomingSettings: backupSettings });
  assert.equal(replace.settings.patient.name, '备份虚构名');
  const merge = planImport({ mode: 'merge', local: [], incoming: [], localSettings: local, incomingSettings: backupSettings });
  assert.equal(merge.settings.patient.name, '本机虚构名');
});

test('planImport 不修改输入数组（纯函数）', () => {
  const local = [rec('a', '2026-12-01T08:00:00+08:00', 120)];
  const snapshot = JSON.stringify(local);
  planImport({ mode: 'merge', local, incoming: [rec('a', '2026-12-01T08:00:00+08:00', 999, '2030-01-01T00:00:00+08:00')] });
  assert.equal(JSON.stringify(local), snapshot);
});

test('planImport 未知模式 → 抛错', () => {
  assert.throws(() => planImport({ mode: 'other', local: [], incoming: [] }));
});
