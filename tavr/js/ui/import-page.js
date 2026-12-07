// 导入与清除（迭代 5，FR-BACKUP-02/03、FR-SET-06）。
// 流程：选文件 → 输入密码 → 读取并校验（不写入）→ 显示记录数与日期范围 → 选覆盖/合并 → 确认 → 事务写入。
// 所有写库经注入的 store 函数完成；本模块不直接访问 IndexedDB。用户文本只用 textContent（SEC-05）。
import { parseBackup, previewBackup, planImport } from '../core/backup.js';
import { validate } from '../core/model.js';

const CLEAR_WORD = '删除';

/**
 * @param {object} deps
 * @param {HTMLElement} deps.root               #page-settings（导入/清除卡片位于其中）
 * @param {() => Promise<object[]>} deps.listRecords
 * @param {() => Promise<object>} deps.loadSettings
 * @param {(a: {mode, records, settings}) => Promise<void>} deps.applyImport  store 层的 applyImport 包装
 * @param {() => Promise<void>} deps.resetAll
 * @param {() => Promise<void>} deps.afterChange   导入或清除后刷新界面
 */
export function bindImportPage(deps) {
  const $ = (id) => document.getElementById(id);
  const els = {
    file: $('import-file'),
    password: $('import-password'),
    read: $('import-read'),
    error: $('import-error'),
    preview: $('import-preview'),
    summary: $('import-summary'),
    confirm: $('import-confirm'),
    status: $('import-status'),
    clearOpen: $('clear-open'),
    clearPanel: $('clear-panel'),
    clearText: $('clear-confirm-text'),
    clearError: $('clear-error'),
    clearConfirm: $('clear-confirm'),
    clearCancel: $('clear-cancel'),
    clearStatus: $('clear-status'),
  };

  /** 读取后待导入的备份（未写入任何数据前保存在内存中） */
  let staged = null;

  const showError = (node, msg) => {
    node.textContent = msg;
    node.hidden = false;
  };
  const hide = (node) => {
    node.hidden = true;
    node.textContent = '';
  };

  function resetPreview() {
    staged = null;
    els.preview.hidden = true;
    els.summary.textContent = '';
    for (const r of document.querySelectorAll('input[name="importMode"]')) r.checked = false;
  }

  /* ---- 读取与预览（不写入） ---- */
  els.read.addEventListener('click', async () => {
    hide(els.error);
    resetPreview();
    const file = els.file.files?.[0];
    if (!file) return showError(els.error, '请先选择备份文件。');
    const password = els.password.value;
    if (!password) return showError(els.error, '请输入备份密码。');

    let text;
    try {
      text = await file.text();
    } catch {
      return showError(els.error, '不是有效的备份文件。');
    }

    let payload;
    try {
      payload = await parseBackup(text, password, (r) => validate(r, {}));
    } catch (err) {
      // 密码错误、文件损坏、非备份、版本过新、记录有误：均不改动数据（T-E2E-07）
      return showError(els.error, err.message);
    } finally {
      els.password.value = '';
    }

    staged = payload;
    const p = previewBackup(payload);
    const range = p.count === 0 ? '（备份中没有记录）' : `最早 ${p.earliest}，最晚 ${p.latest}`;
    els.summary.textContent = `备份中共 ${p.count} 条记录；${range}。请选择导入方式。`;
    els.preview.hidden = false;
  });

  /* ---- 确认导入 ---- */
  els.confirm.addEventListener('click', async () => {
    hide(els.error);
    hide(els.status);
    if (!staged) return showError(els.error, '请先读取备份。');
    const modeNode = document.querySelector('input[name="importMode"]:checked');
    if (!modeNode) return showError(els.error, '请选择导入方式：覆盖或合并。');
    const mode = modeNode.value;

    try {
      const local = await deps.listRecords();
      const localSettings = await deps.loadSettings();
      const plan = planImport({
        mode,
        local,
        incoming: staged.records,
        localSettings,
        incomingSettings: staged.settings,
      });
      await deps.applyImport({ mode, records: plan.records, settings: plan.settings });
      const c = plan.counts;
      els.status.textContent =
        mode === 'replace'
          ? `导入完成：已覆盖为备份内容，共 ${c.added} 条记录。`
          : `导入完成：新增 ${c.added} 条，更新 ${c.updated} 条，跳过 ${c.skipped} 条。`;
      els.status.hidden = false;
      resetPreview();
      await deps.afterChange();
    } catch {
      showError(els.error, '导入失败，原数据未改动。请稍后重试。');
    }
  });

  /* ---- 清除全部数据（FR-SET-06）：必须输入"删除" ---- */
  els.clearOpen.addEventListener('click', () => {
    els.clearPanel.hidden = false;
    els.clearText.value = '';
    els.clearText.focus();
  });
  els.clearCancel.addEventListener('click', () => {
    els.clearPanel.hidden = true;
    hide(els.clearError);
  });
  els.clearConfirm.addEventListener('click', async () => {
    hide(els.clearError);
    if (els.clearText.value.trim() !== CLEAR_WORD) {
      return showError(els.clearError, `请输入"${CLEAR_WORD}"两字以确认。`);
    }
    try {
      await deps.resetAll();
      els.clearPanel.hidden = true;
      els.clearStatus.textContent = '已清除全部数据。';
      els.clearStatus.hidden = false;
      resetPreview();
      await deps.afterChange();
    } catch {
      showError(els.clearError, '清除失败，原数据未改动。请稍后重试。');
    }
  });

  return { resetPreview };
}
