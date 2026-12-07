// 录入流程的纯逻辑（不碰 DOM / IndexedDB）：规范化 → 校验 → 预警评估 → 构建记录。
// 界面（ui/entry.js）只负责收集表单值并根据 status 呈现结果。
import { applyEdit, buildRecord, hasOutOfRange, normalizeInput, validate } from './model.js';
import { evaluate } from './alerts.js';
import { DEFAULT_THRESHOLDS } from './thresholds.js';
import { toLocalIso } from './dates.js';

/**
 * @param {object} raw 表单原始值：{ sys, dia, hr, weight, temp } 为字符串，symptoms 为数组，
 *   measuredAt（ISO，可选），strokeOnsetAt（ISO 或 null），note，symptomOther，recorder，valueConfirmed
 * @param {{ now: Date, id: string, history: object[], thresholds?: object }} ctx
 * @returns {{status:'invalid'|'confirm'|'ok', errors?, needsConfirmation?, record?, alerts?}}
 */
export function prepareRecord(raw, { now, id, history, thresholds = DEFAULT_THRESHOLDS }) {
  const normalized = { ...normalizeInput(raw), ...pick(raw) };
  const result = validate(normalized, { now });

  if (!result.ok) {
    return { status: 'invalid', errors: result.errors };
  }
  if (result.needsConfirmation.length > 0) {
    return { status: 'confirm', needsConfirmation: result.needsConfirmation };
  }

  const draft = { ...normalized, valueConfirmed: normalized.valueConfirmed === true };
  const provisional = buildRecord(draft, { now, id });
  const alerts = evaluate(provisional, history, thresholds);
  const record = buildRecord(draft, { now, id, alerts, thresholdsSnapshot: { ...thresholds } });
  return { status: 'ok', record, alerts };
}

function pick(raw) {
  return {
    measuredAt: raw.measuredAt,
    period: raw.period,
    symptoms: raw.symptoms ?? [],
    strokeOnsetAt: raw.strokeOnsetAt ?? null,
    note: raw.note ?? '',
    symptomOther: raw.symptomOther ?? '',
    recorder: raw.recorder ?? 'patient',
    valueConfirmed: raw.valueConfirmed === true,
  };
}

/**
 * 编辑已有记录（FR-RECORD-03）：校验 → applyEdit（有变化才写 lastRevision）→ 重新评估预警。
 * 无变化时原样返回（不重算预警）。
 * @returns {{status:'invalid'|'confirm'|'ok', errors?, needsConfirmation?, record?}}
 */
export function prepareEdit(existing, raw, { now, history, thresholds = DEFAULT_THRESHOLDS }) {
  const normalized = { ...normalizeInput(raw), ...pick(raw) };
  const result = validate(normalized, { now });
  if (!result.ok) return { status: 'invalid', errors: result.errors };
  if (result.needsConfirmation.length > 0) {
    return { status: 'confirm', needsConfirmation: result.needsConfirmation };
  }
  // 只有用户提供的字段才参与编辑；未提供的测量时间与时段保持原值（不得被改为编辑时刻）
  const changes = {
    sys: normalized.sys,
    dia: normalized.dia,
    hr: normalized.hr,
    weight: normalized.weight,
    temp: normalized.temp,
    symptoms: normalized.symptoms,
    symptomOther: normalized.symptomOther,
    strokeOnsetAt: normalized.strokeOnsetAt,
    recorder: normalized.recorder,
    note: normalized.note,
    valueConfirmed: normalized.valueConfirmed === true && hasOutOfRange(normalized),
  };
  if (normalized.measuredAt) changes.measuredAt = normalized.measuredAt;
  if (normalized.period) changes.period = normalized.period;

  const edited = applyEdit(existing, changes, { now: toLocalIso(now) });
  if (edited === existing) return { status: 'ok', record: existing, changed: false };
  const alerts = evaluate(edited, history.filter((h) => h.id !== existing.id), thresholds);
  return {
    status: 'ok',
    changed: true,
    record: { ...edited, alerts, thresholdsSnapshot: { ...thresholds } },
  };
}
