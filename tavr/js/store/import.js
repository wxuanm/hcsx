// 导入与清除（迭代 5，03 §1、NFR-06）。
// 覆盖导入、合并导入、清除全部数据都在"一个多仓库事务"中完成：任一步失败则全部回滚，原数据不变（T-STORE-05）。
import { defaultSettings } from '../core/settings.js';

// 与 store/settings.js 中的固定键保持一致
const DEFAULT_SETTINGS_KEY = 'settings';

/**
 * @param {object} deps
 * @param {IDBDatabase} deps.db
 * @param {'replace'|'merge'} deps.mode
 * @param {object[]} deps.records     备份中的记录（replace：全部；merge：仅需写入的记录，由 planImport 算出）
 * @param {object} deps.settings      要写入的设置（replace 时为备份设置；merge 时为本机设置，原样写回）
 */
export function applyImport({ db, mode, records, settings }) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['records', 'settings', 'meta'], 'readwrite');
    const rs = tx.objectStore('records');
    const ss = tx.objectStore('settings');
    const ms = tx.objectStore('meta');

    try {
      if (mode === 'replace') rs.clear();
      for (const r of records) rs.put(r);
      ss.put(settings, DEFAULT_SETTINGS_KEY);
      // 导入后数据已变化，备份状态需重新标记（03 §4）
      ms.put({ key: 'recordsChangedSinceBackup', value: true });
    } catch (err) {
      // IndexedDB 的非法键会同步抛出 DataError，但事务并不会因此中止；
      // 必须显式 abort，否则前面的 clear()/put() 仍会提交（部分写入）。T-STORE-05
      try {
        tx.abort();
      } catch {
        // 已中止则忽略
      }
      reject(err);
      return;
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('导入事务已中止，原数据未改动。'));
  });
}

/**
 * 清除全部数据（FR-SET-06）：记录清空、设置恢复默认、元数据重置。同一事务完成。
 */
export function resetAll({ db }) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['records', 'settings', 'meta'], 'readwrite');
    try {
      tx.objectStore('records').clear();
      tx.objectStore('settings').put(defaultSettings(), DEFAULT_SETTINGS_KEY);
      tx.objectStore('meta').clear();
    } catch (err) {
      try { tx.abort(); } catch { /* 已中止 */ }
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('清除事务已中止，原数据未改动。'));
  });
}
