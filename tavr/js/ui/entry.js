// 录入页控制器（05 §3）。收集表单、呈现结果；校验与预警在 core/entry.js，写库经注入的仓库。
import { prepareRecord } from '../core/entry.js';
import { hasRecentRecord, periodCounts, periodOptionLabel } from '../core/status.js';
import { periodOf, localDateKey, toLocalIso, toInputValue } from '../core/dates.js';
import { DEFAULT_THRESHOLDS } from '../core/thresholds.js';
import { renderResult } from './result.js';
import { showUrgent } from './urgent.js';

const EMERGENCY_CODES = ['syncope', 'chest_pain', 'stroke_signs'];
const INDICATORS = ['sys', 'dia', 'hr', 'weight', 'temp'];
const NAMES = { sys: '收缩压', dia: '舒张压', hr: '心率', weight: '体重', temp: '体温' };
const UNITS = { sys: 'mmHg', dia: 'mmHg', hr: '次/分', weight: 'kg', temp: '℃' };

/**
 * @param {object} deps
 * @param {HTMLFormElement} deps.form
 * @param {{ put: Function, listAll: Function }} deps.records  存储仓库（由 app.js 注入）
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.newId]
 * @param {() => object} [deps.thresholds]
 * @param {() => void} [deps.onSaved]  记录写入成功后调用（刷新记录页）
 */
export function bindEntry({
  form,
  records,
  now = () => new Date(),
  newId = () => crypto.randomUUID(),
  thresholds = () => DEFAULT_THRESHOLDS,
  onSaved = () => {},
}) {
  const $ = (id) => document.getElementById(id);
  const el = {
    formError: $('form-error'),
    sysError: $('sys-error'),
    confirmPanel: $('confirm-panel'),
    confirmText: $('confirm-text'),
    confirmKeep: $('confirm-keep'),
    confirmEdit: $('confirm-edit'),
    resultCard: $('result-card'),
    resultTitle: $('result-title'),
    resultList: $('result-list'),
    resultAck: $('result-ack'),
    emergencyInline: $('emergency-inline'),
    strokeWrap: $('stroke-onset-wrap'),
    otherWrap: $('symptom-other-wrap'),
    urgent: $('urgent'),
    repeatPanel: $('repeat-panel'),
    repeatKeep: $('repeat-keep'),
    repeatCancel: $('repeat-cancel'),
    symptomsMore: $('symptoms-more'),
    symptomsMoreSummary: $('symptoms-more').querySelector('summary'),
  };

  /** 超范围待确认的原始输入（确认后再保存） */
  let pending = null;
  /** 10 分钟重复提示时暂存的原始输入（FR-ENTRY-10） */
  let pendingRepeat = null;
  /** 结果卡展示的本次填写项（保存前快照） */
  let shown = [];

  // ---- 症状互斥与联动（05 §3、FR-ENTRY-04）----
  const symptomBoxes = () => [...form.querySelectorAll('input[name="symptoms"]')];
  const noneBox = () => form.querySelector('input[name="symptoms"][value="none"]');
  const selectedSymptoms = () => symptomBoxes().filter((b) => b.checked).map((b) => b.value);

  function syncSymptoms(changed) {
    const none = noneBox();
    if (changed && changed.checked) {
      if (changed === none) {
        symptomBoxes().forEach((b) => {
          if (b !== none) b.checked = false;
        });
      } else if (none.checked) {
        none.checked = false;
      }
    }
    const noneOn = none.checked;
    symptomBoxes().forEach((b) => {
      if (b !== none) b.disabled = noneOn;
    });

    const sel = selectedSymptoms();
    // 症状分组（05 §3）："其他不舒服"标题显示其中已选项数（收起时也能看到）
    const moreCount = [...el.symptomsMore.querySelectorAll('input[name="symptoms"]')].filter((b) => b.checked).length;
    el.symptomsMoreSummary.textContent = moreCount > 0 ? `其他不舒服（已选 ${moreCount} 项）` : '其他不舒服（点开选择）';
    el.emergencyInline.hidden = !sel.some((c) => EMERGENCY_CODES.includes(c));
    el.strokeWrap.hidden = !sel.includes('stroke_signs');
    el.otherWrap.hidden = !sel.includes('other');
  }

  // ---- 测量时间（FR-ENTRY-02：预填当前时间，可修改）----
  // 用户没改过时，时间框跟随当前时间（定时与页面重新可见时刷新），保存时取保存那一刻；改过后不再自动更新，直到清空表单。
  let timeTouched = false;
  function fillNow() {
    form.elements.measuredAt.value = toInputValue(now());
    updatePeriod();
  }
  function refreshNow() {
    if (!timeTouched) fillNow();
  }
  setInterval(refreshNow, 30_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshNow();
  });

  // ---- 时段（FR-ENTRY-03：自动判定，可手动修改；"记为"选择框）----
  // 未手动选择时，时段随测量时间自动变化；手动选择后不再自动变化，直到清空表单。
  // 选项同时显示测量日期当天各时段的记录次数（FR-ALERT-07、05 §3），文字只用 textContent。
  let periodTouched = false;
  /** 最近一次 refreshPeriods 传入的全部记录，测量时间变化时据此重算选项文字 */
  let knownRecords = [];
  const periodSelect = form.elements.period;
  function measuredDate() {
    const raw = form.elements.measuredAt.value;
    return raw ? new Date(raw) : now();
  }
  function updatePeriod() {
    if (!periodTouched) periodSelect.value = periodOf(measuredDate());
    const dateKey = localDateKey(measuredDate());
    const counts = periodCounts(knownRecords, dateKey);
    const todayKey = localDateKey(now());
    for (const opt of periodSelect.options) {
      opt.textContent = periodOptionLabel(opt.value, counts[opt.value], dateKey, todayKey);
    }
  }
  /** 记录有变化（打开 / 回到录入页、保存后）时由 app.js 调用 */
  function refreshPeriods(all) {
    knownRecords = all;
    updatePeriod();
  }

  form.addEventListener('change', (event) => {
    const t = event.target;
    if (t.name === 'symptoms') syncSymptoms(t);
    if (t.name === 'measuredAt') {
      timeTouched = form.elements.measuredAt.value !== '';
      updatePeriod();
    }
    if (t.name === 'period') {
      periodTouched = true;
    }
  });

  // ---- 读取与提交 ----
  function readRaw() {
    refreshNow();
    const raw = {};
    for (const k of INDICATORS) raw[k] = form.elements[k].value;
    raw.symptoms = selectedSymptoms();
    // 未改过时间：按保存那一刻（含秒）；改过：按用户选的时间；被清空：按当前时间
    raw.measuredAt = timeTouched && form.elements.measuredAt.value
      ? toLocalIso(new Date(form.elements.measuredAt.value))
      : undefined;
    raw.strokeOnsetAt = form.elements.strokeOnsetAt.value
      ? toLocalIso(new Date(form.elements.strokeOnsetAt.value))
      : null;
    raw.period = periodTouched ? periodSelect.value : undefined;
    raw.symptomOther = form.elements.symptomOther.value;
    raw.note = form.elements.note.value;
    raw.recorder = form.querySelector('input[name="recorder"]:checked')?.value ?? 'patient';
    return raw;
  }

  function clearMessages() {
    for (const node of [el.formError, el.sysError]) {
      node.hidden = true;
      node.textContent = '';
    }
  }

  function showErrors(errors) {
    if (errors.form) {
      el.formError.textContent = errors.form;
      el.formError.hidden = false;
    }
    const rest = Object.entries(errors).filter(([k]) => k !== 'form').map(([, m]) => m);
    if (rest.length > 0) {
      el.sysError.textContent = rest.join(' ');
      el.sysError.hidden = false;
    }
  }

  function showConfirm(needs) {
    el.confirmText.textContent = `${needs.map((k) => NAMES[k]).join('、')}超出合理录入范围，请核对后再决定。`;
    el.confirmPanel.hidden = false;
    el.confirmKeep.focus();
  }

  function hideConfirm() {
    el.confirmPanel.hidden = true;
    pending = null;
  }

  async function submit(raw, { skipRepeat = false } = {}) {
    const history = await records.listAll();
    const result = prepareRecord(raw, { now: now(), id: newId(), history, thresholds: thresholds() });

    if (result.status === 'invalid') {
      showErrors(result.errors);
      return;
    }
    if (result.status === 'confirm') {
      pending = raw;
      showConfirm(result.needsConfirmation);
      return;
    }

    // FR-ENTRY-10：10 分钟内已有记录时先确认（只在真正保存前问，不影响校验流程）
    if (!skipRepeat && hasRecentRecord(history, now())) {
      pendingRepeat = raw;
      el.repeatPanel.hidden = false;
      el.repeatKeep.focus();
      return;
    }

    await records.put(result.record);
    onSaved();
    shown = describeValues(raw);
    const urgent = result.alerts.filter((a) => a.level === 'urgent');
    if (urgent.length > 0) {
      // 紧急提示关闭后才显示结果卡（05 §3.1）
      showUrgent(el.urgent, urgent, () => showResult(result.alerts));
    } else {
      showResult(result.alerts);
    }
  }

  function showResult(alerts) {
    renderResult({
      card: el.resultCard,
      title: el.resultTitle,
      list: el.resultList,
      alerts,
      values: shown,
    });
    el.resultCard.hidden = false;
    el.resultAck.focus();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearMessages();
    hideConfirm();
    await submit(readRaw());
  });

  el.confirmKeep.addEventListener('click', async () => {
    if (!pending) return;
    const raw = { ...pending, valueConfirmed: true };
    hideConfirm();
    await submit(raw);
  });

  el.repeatKeep.addEventListener('click', async () => {
    if (!pendingRepeat) return;
    const raw = pendingRepeat;
    pendingRepeat = null;
    el.repeatPanel.hidden = true;
    await submit(raw, { skipRepeat: true });
  });

  el.repeatCancel.addEventListener('click', () => {
    pendingRepeat = null;
    el.repeatPanel.hidden = true;
  });

  el.confirmEdit.addEventListener('click', () => {
    hideConfirm();
    const firstEmpty = INDICATORS.find((k) => !form.elements[k].value) ?? 'sys';
    form.elements[firstEmpty].focus();
  });

  // 结果卡需用户点"知道了"才关闭，关闭后才清空表单；记录人保持不变（FR-ENTRY-09、T-E2E-17）
  el.resultAck.addEventListener('click', () => {
    el.resultCard.hidden = true;
    clearForm();
  });

  function clearForm() {
    for (const k of INDICATORS) form.elements[k].value = '';
    timeTouched = false;
    periodTouched = false;
    form.elements.strokeOnsetAt.value = '';
    form.elements.symptomOther.value = '';
    form.elements.note.value = '';
    symptomBoxes().forEach((b) => {
      b.checked = false;
    });
    el.symptomsMore.open = false;
    syncSymptoms(null);
    fillNow();
  }

  // 初始化
  syncSymptoms(null);
  fillNow();

  return { clearForm, refreshPeriods };
}

/** 本次填写的各项，用于结果卡（只列用户实际填写的指标） */
export function describeValues(raw) {
  return INDICATORS.filter((k) => raw[k] !== '' && raw[k] != null).map(
    (k) => `${NAMES[k]} ${raw[k]} ${UNITS[k]}`,
  );
}
