// IndexedDB 打开与结构升级（03 §1）。不包含 DOM 操作。
export const DB_NAME = 'tavr-monitor';
export const DB_VERSION = 1;

/**
 * 打开数据库。factory 由调用方注入（浏览器中为 indexedDB，测试中为 fake-indexeddb）。
 * @returns {Promise<IDBDatabase>}
 */
export function openDb(factory, name = DB_NAME) {
  return new Promise((resolve, reject) => {
    const req = factory.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('records')) {
        const records = db.createObjectStore('records', { keyPath: 'id' });
        records.createIndex('measuredAt', 'measuredAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings');
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
