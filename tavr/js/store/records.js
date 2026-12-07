// 记录读写（03 §1）。每次操作一个事务；Promise 在事务提交后才 resolve（NFR-06）。
const STORE = 'records';

export function createRecordsRepo(db) {
  function run(mode, work) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 事务已中止'));
    });
  }

  return {
    put: (record) => run('readwrite', (s) => s.put(record)),
    get: (id) => run('readonly', (s) => s.get(id)),
    delete: (id) => run('readwrite', (s) => s.delete(id)),
    /** 按测量时间升序（03 §1） */
    listAll: () =>
      run('readonly', (s) => s.getAll()).then((list) =>
        list.sort((a, b) => Date.parse(a.measuredAt) - Date.parse(b.measuredAt)),
      ),
  };
}
