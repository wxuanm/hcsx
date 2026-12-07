// 元数据读写（03 §4）。每次写入一个事务。
const STORE = 'meta';

export function createMetaRepo(db) {
  const tx = (mode, work) =>
    new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = work(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error ?? new Error('IndexedDB 事务已中止'));
    });

  const put = (key, value) => tx('readwrite', (s) => s.put({ key, value }));

  return {
    get: (key) =>
      tx('readonly', (s) => s.get(key)).then((row) => (row ? row.value : undefined)),
    set: put,
    /** 记录增删改后调用（03 §4） */
    markChanged: () => put('recordsChangedSinceBackup', true),
    /** 备份导出并读回校验成功后调用（03 §4、T-STORE-07） */
    markBackedUp: async (isoTime) => {
      await put('lastBackupAt', isoTime);
      await put('recordsChangedSinceBackup', false);
    },
  };
}
