import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { openDb } from '../../tavr/js/store/db.js';
import { createRecordsRepo } from '../../tavr/js/store/records.js';
import { createMetaRepo } from '../../tavr/js/store/meta.js';
import { applyEdit } from '../../tavr/js/core/model.js';

const base = (over = {}) => ({
  id: 'e1',
  measuredAt: '2026-12-07T08:00:00+08:00',
  period: 'morning',
  sys: 120,
  dia: 80,
  hr: 70,
  weight: null,
  temp: null,
  symptoms: [],
  strokeOnsetAt: null,
  valueConfirmed: false,
  lastRevision: null,
  symptomOther: '',
  recorder: 'patient',
  note: '',
  alerts: [],
  thresholdsSnapshot: {},
  createdAt: '2026-12-07T08:00:00+08:00',
  updatedAt: '2026-12-07T08:00:00+08:00',
  ...over,
});

const fresh = async () => createRecordsRepo(await openDb(new IDBFactory(), 'tavr-monitor'));

test('T-STORE-04 编辑记录更新 updatedAt，createdAt 不变', () => {
  const now = '2026-12-07T09:00:00+08:00';
  const before = base();
  const after = applyEdit(before, { hr: 45 }, { now });
  assert.equal(after.createdAt, before.createdAt);
  assert.equal(after.updatedAt, now);
});

test('T-MODEL-21 编辑且字段有变化 → lastRevision 为编辑前版本；再次编辑 → 被覆盖为上一次编辑前的版本', () => {
  const t1 = '2026-12-07T09:00:00+08:00';
  const t2 = '2026-12-07T10:00:00+08:00';
  const r0 = base();
  const r1 = applyEdit(r0, { hr: 45 }, { now: t1 });
  assert.equal(r1.lastRevision.hr, 70, '编辑前 hr 为 70');
  assert.equal(r1.lastRevision.at, t1);
  const r2 = applyEdit(r1, { hr: 50 }, { now: t2 });
  assert.equal(r2.lastRevision.hr, 45, '第二次编辑前的 hr 为 45');
  assert.equal(r2.hr, 50);
});

test('T-MODEL-21 仅保存无变化 → lastRevision 不变', () => {
  const t1 = '2026-12-07T09:00:00+08:00';
  const r1 = applyEdit(base(), { hr: 45 }, { now: t1 });
  const same = applyEdit(r1, { hr: 45 }, { now: '2026-12-07T11:00:00+08:00' });
  assert.deepEqual(same.lastRevision, r1.lastRevision);
  assert.equal(same.updatedAt, r1.updatedAt, '无变化不更新 updatedAt');
});

test('T-STORE-08 编辑后 lastRevision 持久化，编辑前的数值可读回', async () => {
  const repo = await fresh();
  const t1 = '2026-12-07T09:00:00+08:00';
  await repo.put(base());
  const edited = applyEdit(await repo.get('e1'), { hr: 45 }, { now: t1 });
  await repo.put(edited);
  const back = await repo.get('e1');
  assert.equal(back.hr, 45);
  assert.equal(back.lastRevision.hr, 70);
});

test('T-STORE-03 delete 删除记录，get 返回 undefined', async () => {
  const repo = await fresh();
  await repo.put(base());
  await repo.delete('e1');
  assert.equal(await repo.get('e1'), undefined);
});

test('T-STORE-07 记录增删改后 recordsChangedSinceBackup = true；备份完成后为 false 且 lastBackupAt 更新', async () => {
  const db = await openDb(new IDBFactory(), 'tavr-monitor');
  const records = createRecordsRepo(db);
  const meta = createMetaRepo(db);
  const t = '2026-12-07T21:00:00+08:00';

  assert.equal(await meta.get('recordsChangedSinceBackup'), undefined);
  await records.put(base());
  await meta.markChanged();
  assert.equal(await meta.get('recordsChangedSinceBackup'), true);

  await meta.markBackedUp(t);
  assert.equal(await meta.get('recordsChangedSinceBackup'), false);
  assert.equal(await meta.get('lastBackupAt'), t);
});
