import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  encryptBackup,
  decryptBackup,
  backupFileName,
  validatePassword,
  KDF_ITERATIONS,
  ERR_BAD,
} from '../../tavr/js/core/backup.js';

// 虚构测试数据
const PAYLOAD = {
  schemaVersion: 1,
  exportedAt: '2026-12-07T21:00:00+08:00',
  appVersion: '0.3.0',
  settings: { schemaVersion: 1 },
  records: [
    {
      id: 'r1',
      measuredAt: '2026-12-07T08:15:00+08:00',
      period: 'morning',
      sys: 132,
      dia: 78,
      hr: 72,
      weight: 61.4,
      temp: null,
      symptoms: ['stroke_signs'],
      strokeOnsetAt: '2026-12-07T07:30:00+08:00',
      valueConfirmed: false,
      lastRevision: { at: '2026-12-07T08:20:00+08:00', sys: 130 },
      symptomOther: '',
      recorder: 'patient',
      note: '虚构备注',
      alerts: [],
      thresholdsSnapshot: {},
      createdAt: '2026-12-07T08:15:00+08:00',
      updatedAt: '2026-12-07T08:20:00+08:00',
    },
  ],
};
const PASSWORD = 'test-pass-123';

test('T-BACKUP-01 加密后解密得到相同数据（往返）', async () => {
  const file = await encryptBackup(PAYLOAD, PASSWORD);
  const back = await decryptBackup(file, PASSWORD);
  assert.deepEqual(back, PAYLOAD);
});

test('T-BACKUP-02 两次加密同一数据，salt、iv、密文均不同', async () => {
  const a = await encryptBackup(PAYLOAD, PASSWORD);
  const b = await encryptBackup(PAYLOAD, PASSWORD);
  assert.notEqual(a.kdf.salt, b.kdf.salt);
  assert.notEqual(a.cipher.iv, b.cipher.iv);
  assert.notEqual(a.data, b.data);
});

test('T-BACKUP-03 外层 JSON 字段与 03 §5.1 一致，明文中不出现患者字段', async () => {
  const file = await encryptBackup(PAYLOAD, PASSWORD);
  assert.equal(file.format, 'tavr-backup');
  assert.equal(file.formatVersion, 1);
  assert.ok(file.createdAt);
  assert.deepEqual(Object.keys(file).sort(), ['cipher', 'createdAt', 'data', 'format', 'formatVersion', 'kdf']);
  // 外层没有任何明文患者字段（只有随机的 base64 salt/iv/密文）
  assert.equal('records' in file || 'settings' in file || 'note' in file, false);
  // 密文中不能以明文形式出现患者数据（解码后逐字节检查）
  const cipherBytes = Buffer.from(file.data, 'base64').toString('latin1');
  for (const forbidden of ['虚构备注', '"sys"', '"records"', '"measuredAt"']) {
    assert.equal(Buffer.from(cipherBytes, 'latin1').toString('utf8').includes(forbidden), false, `密文含明文 ${forbidden}`);
  }
});

test('T-BACKUP-04 迭代次数为 600000，算法参数正确', async () => {
  const file = await encryptBackup(PAYLOAD, PASSWORD);
  assert.equal(KDF_ITERATIONS, 600000);
  assert.deepEqual(
    { name: file.kdf.name, hash: file.kdf.hash, iterations: file.kdf.iterations },
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000 },
  );
  assert.equal(file.cipher.name, 'AES-GCM');
  assert.equal(Buffer.from(file.kdf.salt, 'base64').length, 16);
  assert.equal(Buffer.from(file.cipher.iv, 'base64').length, 12);
});

test('T-BACKUP-05 错误密码 → 统一错误；篡改密文 1 字节 → 同一错误', async () => {
  const file = await encryptBackup(PAYLOAD, PASSWORD);
  await assert.rejects(decryptBackup(file, 'wrong-password'), { message: ERR_BAD });

  const bytes = Buffer.from(file.data, 'base64');
  bytes[0] ^= 0x01;
  const tampered = { ...file, data: bytes.toString('base64') };
  await assert.rejects(decryptBackup(tampered, PASSWORD), { message: ERR_BAD });
});

test('T-BACKUP-06 非备份文件（任意 JSON、format 不对）→ "不是有效的备份文件"', async () => {
  await assert.rejects(decryptBackup({ hello: 'world' }, PASSWORD), { message: '不是有效的备份文件。' });
  await assert.rejects(decryptBackup({ format: 'other', formatVersion: 1 }, PASSWORD), { message: '不是有效的备份文件。' });
});

test('T-BACKUP-07 内层 schemaVersion 高于当前 → "请先更新应用"', async () => {
  const future = { ...PAYLOAD, schemaVersion: 99 };
  const file = await encryptBackup(future, PASSWORD);
  await assert.rejects(decryptBackup(file, PASSWORD), { message: '请先更新应用后再导入此备份。' });
});

test('T-BACKUP-12 密码少于 6 位、两次不一致 → 校验失败', () => {
  assert.equal(validatePassword('12345', '12345').ok, false);
  assert.equal(validatePassword('123456', '123457').ok, false);
  assert.equal(validatePassword('123456', '123456').ok, true);
});

test('T-BACKUP-13 文件名格式 tavr-backup-YYYYMMDD-HHmm.tavrbak 且不含姓名', () => {
  const name = backupFileName(new Date(2026, 11, 7, 21, 5));
  assert.equal(name, 'tavr-backup-20261207-2105.tavrbak');
});

test('T-BACKUP-14 内层完整保留新增字段，解密后逐字段相等', async () => {
  const back = await decryptBackup(await encryptBackup(PAYLOAD, PASSWORD), PASSWORD);
  const r = back.records[0];
  assert.equal(r.strokeOnsetAt, PAYLOAD.records[0].strokeOnsetAt);
  assert.equal(r.valueConfirmed, false);
  assert.deepEqual(r.lastRevision, PAYLOAD.records[0].lastRevision);
});

import { verifyBackup, checksum } from '../../tavr/js/core/backup.js';

test('T-BACKUP-VERIFY 导出后读回校验：记录数与内容一致 → ok', async () => {
  const file = await encryptBackup(PAYLOAD, PASSWORD);
  const r = await verifyBackup(file, PASSWORD, PAYLOAD.records);
  assert.deepEqual(r, { ok: true, count: 1 });
});

test('T-BACKUP-VERIFY 记录数不一致 → 失败', async () => {
  const file = await encryptBackup(PAYLOAD, PASSWORD);
  const r = await verifyBackup(file, PASSWORD, [...PAYLOAD.records, PAYLOAD.records[0]]);
  assert.equal(r.ok, false);
});

test('T-BACKUP-VERIFY 内容被改动（同数量）→ 失败', async () => {
  const file = await encryptBackup(PAYLOAD, PASSWORD);
  const changed = [{ ...PAYLOAD.records[0], sys: 999 }];
  const r = await verifyBackup(file, PASSWORD, changed);
  assert.equal(r.ok, false);
});

test('checksum 与键顺序无关（含嵌套对象），内容不同则不同', () => {
  assert.equal(checksum({ a: 1, b: 2 }), checksum({ b: 2, a: 1 }));
  assert.equal(checksum({ x: { p: 1, q: 2 } }), checksum({ x: { q: 2, p: 1 } }));
  assert.notEqual(checksum({ a: 1 }), checksum({ a: 2 }));
});
