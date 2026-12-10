// 编辑页（FR-RECORD-03）：预填已有值，保存时经 core/entry.js 的 prepareEdit 校验、写 lastRevision、重算预警。
import { prepareEdit } from '../core/entry.js';
import { DEFAULT_THRESHOLDS } from '../core/thresholds.js';

const INDICATORS = ['sys', 'dia', 'hr', 'weight', 'temp'];

/**
 * @param {object} deps
 * @param {HTMLFormElement} deps.form
 * @param {{ get: Function, put: Function, listAll: Function }} deps.records
 * @param {() => Date} [deps.now]
 * @param {(id: string) => void} deps.onDone  保存或取消后回到记录页
 * @param {(hash: string) => void} deps.onLeave  用户确认放弃修改后，前往被拦截的目标（hash）
 */
export function bindEdit({ form, records, now = () => new Date(), thresholds = () => DEFAULT_THRESHOLDS, onDone, onLeave = () => {} }) {
  const errorEl = document.getElementById('edit-error');
  const cancel = document.getElementById('edit-cancel');
  let current = null;

  async function open(id) {
    const rec = await records.get(id);
    if (!rec) {
      onDone();
      return;
    }
    current = rec;
    for (const k of INDICATORS) form.elements[k].value = rec[k] ?? '';
    form.elements.note.value = rec.note ?? '';
    errorEl.hidden = true;
    errorEl.textContent = '';
    leavePanel.hidden = true;
    pendingLeave = null;
  }

  /* ---- 离开前确认（05 §5）：有未保存修改时，切页先确认 ---- */
  const leavePanel = document.getElementById('edit-leave');
  const leaveDiscard = document.getElementById('edit-leave-discard');
  const leaveStay = document.getElementById('edit-leave-stay');
  /** 被拦截的离开目标（hash），确认"放弃修改"后再前往 */
  let pendingLeave = null;

  /** 表单是否与进入时（已保存的记录）不同 */
  function isDirty() {
    if (!current) return false;
    for (const k of INDICATORS) {
      if (form.elements[k].value !== String(current[k] ?? '')) return true;
    }
    return form.elements.note.value !== (current.note ?? '');
  }

  /** 路由层调用：返回 true 表示应拦截本次离开（已显示确认面板） */
  function interceptLeave(targetHash) {
    if (!current || !isDirty()) return false;
    pendingLeave = targetHash;
    leavePanel.hidden = false;
    leaveStay.focus();
    return true;
  }

  leaveDiscard.addEventListener('click', () => {
    const target = pendingLeave;
    current = null;
    pendingLeave = null;
    leavePanel.hidden = true;
    if (target !== null) onLeave(target);
  });

  leaveStay.addEventListener('click', () => {
    pendingLeave = null;
    leavePanel.hidden = true;
    form.elements[INDICATORS.find((k) => !form.elements[k].value) ?? 'sys'].focus();
  });

  const confirmPanel = document.getElementById('edit-confirm');
  const confirmText = document.getElementById('edit-confirm-text');
  const confirmKeep = document.getElementById('edit-confirm-keep');
  const confirmEdit = document.getElementById('edit-confirm-edit');
  let pendingRaw = null;

  function readRaw() {
    const raw = {};
    for (const k of INDICATORS) raw[k] = form.elements[k].value;
    raw.note = form.elements.note.value;
    raw.symptoms = current.symptoms ?? [];
    raw.symptomOther = current.symptomOther ?? '';
    raw.strokeOnsetAt = current.strokeOnsetAt ?? null;
    raw.recorder = current.recorder;
    raw.measuredAt = current.measuredAt;
    raw.period = current.period;
    return raw;
  }

  async function submit(raw) {
    const history = await records.listAll();
    const result = prepareEdit(current, raw, { now: now(), history, thresholds: thresholds() });
    if (result.status === 'invalid') {
      errorEl.textContent = Object.values(result.errors).join(' ');
      errorEl.hidden = false;
      return;
    }
    if (result.status === 'confirm') {
      // FR-ENTRY-07：超范围需用户确认，不静默保存
      pendingRaw = raw;
      const labels = { sys: '收缩压', dia: '舒张压', hr: '心率', weight: '体重', temp: '体温' };
      confirmText.textContent = `${result.needsConfirmation.map((k) => labels[k]).join('、')}超出合理录入范围，请核对后再决定。`;
      confirmPanel.hidden = false;
      confirmKeep.focus();
      return;
    }
    if (result.changed) await records.put(result.record);
    current = null;
    pendingRaw = null;
    confirmPanel.hidden = true;
    onDone();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!current) return;
    errorEl.hidden = true;
    confirmPanel.hidden = true;
    await submit(readRaw());
  });

  confirmKeep.addEventListener('click', async () => {
    if (!pendingRaw) return;
    await submit({ ...pendingRaw, valueConfirmed: true });
  });

  confirmEdit.addEventListener('click', () => {
    pendingRaw = null;
    confirmPanel.hidden = true;
    form.elements[INDICATORS.find((k) => !form.elements[k].value) ?? 'sys'].focus();
  });

  cancel.addEventListener('click', () => {
    if (interceptLeave('#/records')) return;
    current = null;
    pendingRaw = null;
    confirmPanel.hidden = true;
    onDone();
  });

  return { open, interceptLeave, isDirty: () => isDirty() };
}
