// 设置读写（03 §3）。单个固定键 "settings"，每次写入一个事务。
// 读取经 core/settings.js 的 normalizeSettings 补齐缺失项（T-MODEL-11）。
import { normalizeSettings } from '../core/settings.js';

const STORE = 'settings';
const KEY = 'settings';

export function createSettingsRepo(db) {
  const tx = (mode, work) =>
    new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = work(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error ?? new Error('IndexedDB 事务已中止'));
    });

  return {
    /** 读取；不存在时写入默认设置（T-STORE-02） */
    async load() {
      const stored = await tx('readonly', (s) => s.get(KEY));
      const settings = normalizeSettings(stored);
      if (stored === undefined) await this.save(settings);
      return settings;
    },
    async save(settings) {
      await tx('readwrite', (s) => s.put(settings, KEY));
      return settings;
    },
  };
}
