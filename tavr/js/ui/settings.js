// 设置页（迭代 3 范围：持久存储状态、加密备份导出；05 §7）。
// 错误与状态文本一律 textContent（SEC-05）。备份密码不落盘、不保存（FR-BACKUP-05、SEC-07）。
import { exportBackup, downloadBlob } from '../store/backup-export.js';
import { persistenceLabel } from '../store/persist.js';

/**
 * @param {object} deps
 * @param {HTMLFormElement} deps.form        #backup-form
 * @param {{ listAll: Function }} deps.records
 * @param {() => Promise<object>} deps.loadSettings  取当前设置（随备份保存，FR-BACKUP-01）
 * @param {{ markBackedUp: Function, get: Function }} deps.meta
 * @param {() => Promise<string>} deps.persistState  返回 'granted'|'denied'|'unsupported'
 * @param {string} deps.appVersion
 * @param {(iso: string|undefined) => void} [deps.onExported]
 */
export function bindSettings({ form, records, meta, loadSettings, persistState, appVersion, onExported = () => {} }) {
  const $ = (id) => document.getElementById(id);
  const persistEl = $('persist-status');
  const lastEl = $('last-backup');
  const errorEl = $('backup-error');
  const statusEl = $('backup-status');

  function showError(msg) {
    statusEl.hidden = true;
    statusEl.textContent = '';
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }
  function showStatus(msg) {
    errorEl.hidden = true;
    errorEl.textContent = '';
    statusEl.textContent = msg;
    statusEl.hidden = false;
  }

  async function refresh() {
    const state = await persistState();
    persistEl.textContent = persistenceLabel(state);
    const last = await meta.get('lastBackupAt');
    lastEl.textContent = last
      ? `上次导出备份：${new Date(last).toLocaleString('zh-CN')}`
      : '尚未导出备份';
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const pw = form.elements.pw.value;
    const pw2 = form.elements.pw2.value;
    const result = await exportBackup({
      pw,
      pw2,
      records,
      meta,
      settings: await loadSettings(),
      appVersion,
    });
    // 密码用完即清空，不留在表单中
    form.elements.pw.value = '';
    form.elements.pw2.value = '';

    if (!result.ok) {
      showError(result.error);
      return;
    }
    downloadBlob(result.blob, result.filename);
    showStatus(`已导出 ${result.count} 条记录，并通过读回校验。文件 ${result.filename} 已开始下载；建议再发到电脑或网盘保存一份。`);
    await refresh();
    onExported(await meta.get('lastBackupAt'));
  });

  return { refresh };
}
