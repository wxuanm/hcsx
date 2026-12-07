// 录入页（迭代 1：仅收缩压）。
// 校验失败或超出合理范围时不保存；超范围迭代 2 才提供二次确认面板（FR-ENTRY-07）。
import { buildRecord, parseNumberField, validate } from '../core/model.js';

/**
 * @param {object} deps
 * @param {HTMLFormElement} deps.form
 * @param {{ put: (r: object) => Promise<any> }} deps.records  存储仓库（由 app.js 注入）
 * @param {() => void} deps.onSaved  保存成功后调用（刷新列表）
 * @param {() => string} [deps.newId]
 * @param {() => Date} [deps.now]
 */
export function bindEntryForm({ form, records, onSaved, newId = () => crypto.randomUUID(), now = () => new Date() }) {
  const input = form.elements.sys;
  const errorEl = document.getElementById('sys-error');
  const statusEl = document.getElementById('status');

  const showError = (msg) => {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  };
  const clearMessages = () => {
    errorEl.hidden = true;
    errorEl.textContent = '';
    statusEl.hidden = true;
    statusEl.textContent = '';
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearMessages();

    const sys = parseNumberField(input.value);
    const result = validate({ sys });

    if (!result.ok) {
      showError(result.errors.sys ?? result.errors.form);
      return;
    }
    if (result.needsConfirmation.length > 0) {
      showError('请检查数值：收缩压超出合理录入范围，请核对后重新输入。');
      return;
    }

    try {
      await records.put(buildRecord({ sys }, { now: now(), id: newId() }));
    } catch {
      showError('保存失败，请重试。数据未保存。');
      return;
    }

    input.value = '';
    statusEl.textContent = '已保存';
    statusEl.hidden = false;
    onSaved();
  });
}
