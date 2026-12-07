import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { openDb } from '../../tavr/js/store/db.js';
import { createRecordsRepo } from '../../tavr/js/store/records.js';
import { createSettingsRepo } from '../../tavr/js/store/settings.js';
import { createMetaRepo } from '../../tavr/js/store/meta.js';
import { applyImport, resetAll } from '../../tavr/js/store/import.js';
import { defaultSettings } from '../../tavr/js/core/settings.js';

const rec = (id, measuredAt, sys = 120) => ({
  id, measuredAt, period: 'morning', sys, dia: 80, hr: 70, weight: null, temp: null,
  symptoms: [], strokeOnsetAt: null, valueConfirmed: false, lastRevision: null,
  symptomOther: '', recorder: 'patient', note: '', alerts: [], thresholdsSnapshot: {},
  createdAt: measuredAt, updatedAt: measuredAt,
});

const fresh = async () => {
  const db = await openDb(new IDBFactory(), 'tavr-monitor');
  return { db, records: createRecordsRepo(db), settings: createSettingsRepo(db), meta: createMetaRepo(db) };
};

test('T-STORE-05 覆盖导入在一个事务中完成：中途失败时原数据不变', async () => {
  const { db, records, settings, meta } = await fresh();
  await records.put(rec('keep-1', '2026-12-01T08:00:00+08:00', 111));
  await settings.save(defaultSettings());

  // 模拟写入中途失败：传入的记录中有一条会使 put 抛错（非法键：undefined id）
  const bad = { ...rec('x', '2026-12-02T08:00:00+08:00'), id: undefined };
  await assert.rejects(applyImport({ db, mode: 'replace', records: [rec('new-1', '2026-12-03T08:00:00+08:00'), bad], settings: defaultSettings() }));

  const after = await records.listAll();
  assert.deepEqual(after.map((r) => r.id), ['keep-1'], '失败后本机记录未被清空或部分写入');
  assert.equal(after[0].sys, 111);
  assert.equal(await meta.get('recordsChangedSinceBackup'), undefined, '失败时不标记为已变更');
});

test('覆盖导入成功：记录等于备份内容，设置同步，并标记已变更（备份待导出）', async () => {
  const { db, records, settings, meta } = await fresh();
  await records.put(rec('old', '2026-12-01T08:00:00+08:00'));
  const incomingSettings = defaultSettings();
  incomingSettings.patient.name = '备份虚构名';
  await applyImport({ db, mode: 'replace', records: [rec('a', '2026-12-02T08:00:00+08:00')], settings: incomingSettings });

  assert.deepEqual((await records.listAll()).map((r) => r.id), ['a']);
  assert.equal((await settings.load()).patient.name, '备份虚构名');
  assert.equal(await meta.get('recordsChangedSinceBackup'), true);
});

test('合并导入：只写入新增与采用的记录，本机独有的记录保留', async () => {
  const { db, records } = await fresh();
  await records.put(rec('local-only', '2026-12-01T08:00:00+08:00'));
  await applyImport({ db, mode: 'merge', records: [rec('incoming', '2026-12-02T08:00:00+08:00')], settings: defaultSettings() });
  assert.deepEqual((await records.listAll()).map((r) => r.id).sort(), ['incoming', 'local-only']);
});

test('T-STORE-06 清除全部数据后记录为空、设置恢复默认', async () => {
  const { db, records, settings, meta } = await fresh();
  await records.put(rec('a', '2026-12-01T08:00:00+08:00'));
  const s = defaultSettings();
  s.patient.name = '将被清除';
  await settings.save(s);
  await meta.markChanged();

  await resetAll({ db });

  assert.deepEqual(await records.listAll(), []);
  assert.equal((await settings.load()).patient.name, '', '设置恢复默认');
  assert.equal(await meta.get('recordsChangedSinceBackup'), undefined, '清除后元数据重置');
});
