// 录入流程的纯逻辑（不碰 DOM / IndexedDB）：规范化 → 校验 → 预警评估 → 构建记录。
// 界面（ui/entry.js）只负责收集表单值并根据 status 呈现结果。
import { buildRecord, normalizeInput, validate } from './model.js';
import { evaluate } from './alerts.js';
import { DEFAULT_THRESHOLDS } from './thresholds.js';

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
