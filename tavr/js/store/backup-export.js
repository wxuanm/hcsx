// 备份导出的协调（store 层）：读取数据 → 加密 → 读回校验 → 成功后才更新元数据。
// 只在本地完成（无网络请求）；成功读回校验后才记录 lastBackupAt（03 §4、迭代 3 DoD）。
import { encryptBackup, decryptBackup, verifyBackup, backupFileName, validatePassword } from '../core/backup.js';
import { CURRENT_SCHEMA_VERSION } from '../core/backup.js';

/**
 * @param {object} deps
 * @param {{ listAll: () => Promise<object[]> }} deps.records
 * @param {{ markBackedUp: (iso: string) => Promise<void> }} deps.meta
 * @param {object} deps.settings   当前设置（03 §7：备份包含完整 Settings 对象；FR-BACKUP-01）
 * @param {() => Date} [deps.now]
 * @param {string} [deps.appVersion]
 * @returns {Promise<{ok: true, filename: string, blob: Blob, count: number} | {ok: false, error: string}>}
 */
export async function exportBackup({ pw, pw2, records, meta, settings, now = () => new Date(), appVersion = '' }) {
  const check = validatePassword(pw, pw2);
  if (!check.ok) return { ok: false, error: check.error };

  const list = await records.listAll();
  const stamp = now();
  const payload = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: stamp.toISOString(),
    appVersion,
    settings,
    records: list,
  };

  const file = await encryptBackup(payload, pw, stamp);
  // 读回校验：解密导出的文件并与导出前的记录逐条比对
  const verified = await verifyBackup(file, pw, list);
  if (!verified.ok) {
    return { ok: false, error: `导出文件读回校验失败：${verified.reason}请不要删除原数据，稍后重试。` };
  }

  await meta.markBackedUp(stamp.toISOString());
  const blob = new Blob([JSON.stringify(file)], { type: 'application/octet-stream' });
  return { ok: true, filename: backupFileName(stamp), blob, count: list.length };
}

/** 触发浏览器下载（本地文件，不发起网络请求） */
export function downloadBlob(blob, filename, doc = document) {
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 供测试与 UI 使用
export { decryptBackup };
