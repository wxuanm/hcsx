import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { openDb } from '../../tavr/js/store/db.js';
import { createRecordsRepo } from '../../tavr/js/store/records.js';

const rec = (id, measuredAt, sys) => ({
  id, measuredAt, period: 'morning', sys, dia: null, hr: null, weight: null, temp: null,
  symptoms: [], valueConfirmed: false, lastRevision: null, recorder: 'patient',
  alerts: [], thresholdsSnapshot: {}, createdAt: measuredAt, updatedAt: measuredAt,
});

test('T-STORE-01 首次打开创建 3 个对象仓库与 measuredAt 索引', async () => {
  const db = await openDb(new IDBFactory(), 'tavr-monitor');
  assert.deepEqual([...db.objectStoreNames].sort(), ['meta', 'records', 'settings']);
  const store = db.transaction('records', 'readonly').objectStore('records');
  assert.ok(store.indexNames.contains('measuredAt'));
  db.close();
});

test('T-STORE-03 put 后 listAll 按测量时间升序返回', async () => {
  const repo = createRecordsRepo(await openDb(new IDBFactory(), 'tavr-monitor'));
  await repo.put(rec('b', '2026-12-07T20:00:00+08:00', 130));
  await repo.put(rec('a', '2026-12-07T08:00:00+08:00', 120));
  await repo.put(rec('c', '2026-12-08T08:00:00+08:00', 125));
  const all = await repo.listAll();
  assert.deepEqual(all.map((r) => r.id), ['a', 'b', 'c']);
  assert.equal(all[0].sys, 120);
});

test('T-STORE-03 同一 id 再次 put 为覆盖（编辑的基础）', async () => {
  const repo = createRecordsRepo(await openDb(new IDBFactory(), 'tavr-monitor'));
  await repo.put(rec('x', '2026-12-07T08:00:00+08:00', 120));
  await repo.put(rec('x', '2026-12-07T08:00:00+08:00', 122));
  const all = await repo.listAll();
  assert.equal(all.length, 1);
  assert.equal(all[0].sys, 122);
});
