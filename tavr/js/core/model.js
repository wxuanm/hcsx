// 记录模型：规范化、校验、构建（纯函数；03 §2）
import { periodOf, toLocalIso } from './dates.js';

/** 03 §2.2 合理录入范围：超出则需二次确认（FR-ENTRY-07） */
export const RANGES = Object.freeze({
  sys: { min: 50, max: 260, integer: true },
  dia: { min: 30, max: 160, integer: true },
  hr: { min: 20, max: 250, integer: true },
  weight: { min: 20.0, max: 250.0, integer: false },
  temp: { min: 33.0, max: 43.0, integer: false },
});
export const SYS_RANGE = RANGES.sys;

/** 是否存在超出合理录入范围的指标（03 §2.2） */
export function hasOutOfRange(input) {
  return ['sys', 'dia', 'hr', 'weight', 'temp'].some((k) => {
    const v = input[k];
    return typeof v === 'number' && (v < RANGES[k].min || v > RANGES[k].max);
  });
}

/** 症状代码（02 §4）。`none` 为"今日无以上不适"，与其他代码互斥。 */
export const SYMPTOM_CODES = Object.freeze([
  'none',
  'dyspnea',
  'edema',
  'dizziness',
  'syncope',
  'chest_pain',
  'palpitation',
  'puncture_site',
  'bleeding',
  'stroke_signs',
  'other',
]);

/** 症状中文名称（02 §4、§6；与录入页 chip 文字一致）。界面与汇总只显示名称，不显示代码。 */
export const SYMPTOM_LABELS = Object.freeze({
  none: '今日无以上不适',
  dyspnea: '气短/憋气',
  edema: '下肢水肿',
  dizziness: '头晕/眼前发黑',
  syncope: '晕倒',
  chest_pain: '胸痛/胸闷',
  palpitation: '心慌/心跳不齐',
  puncture_site: '穿刺口异常',
  bleeding: '出血',
  stroke_signs: '肢体无力/口歪/说话不清',
  other: '其他',
});

/** 单个症状的显示文字：`other` 有描述时显示"其他（描述）"；未知代码原样返回 */
export function symptomText(code, rec = {}) {
  if (code === 'other' && rec.symptomOther) return `其他（${rec.symptomOther}）`;
  return SYMPTOM_LABELS[code] ?? code;
}

export const NOTE_MAX = 500;
export const SYMPTOM_OTHER_MAX = 100;
const CLOCK_SKEW_MS = 5 * 60_000;

/**
 * 将用户输入的文本规范化为数字（03 §2.2：全角数字、全角小数点转半角）。
 * 空输入返回 null；非数字返回 NaN（由 validate 报错）。
 */
export function parseNumberField(raw) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw)
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, '.')
    .trim();
  if (s === '') return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/** 数值字段：小数超过 1 位四舍五入到 1 位（03 §2.2）。先按 6 位小数取整，避免 61.45 这类浮点误差 */
function roundToOneDecimal(n) {
  return Math.round(Number((n * 10).toFixed(6))) / 10;
}

/**
 * 将表单原始输入（字符串）规范化为记录字段。
 * 不做范围判断，只做类型转换与舍入；错误由 validate 报告。
 */
export function normalizeInput(raw) {
  const out = {};
  for (const key of ['sys', 'dia', 'hr', 'weight', 'temp']) {
    const n = parseNumberField(raw[key]);
    if (n === null || Number.isNaN(n)) {
      out[key] = n;
    } else if (key === 'weight' || key === 'temp') {
      out[key] = roundToOneDecimal(n);
    } else {
      out[key] = n;
    }
  }
  return out;
}

/**
 * 校验记录输入（03 §2.2）。返回 `{ ok, errors, needsConfirmation }`。
 * - ok=false：硬性错误，不可保存；
 * - needsConfirmation 非空：超出合理范围，需用户确认（valueConfirmed）后方可保存。
 * opts.now：当前时间（用于测量时间上限校验）；未提供则不校验时间上限。
 */
export function validate(input, opts = {}) {
  const errors = {};
  const needsConfirmation = [];
  const indicators = ['sys', 'dia', 'hr', 'weight', 'temp'];

  for (const key of indicators) {
    const v = input[key] ?? null;
    if (v === null) continue;
    const rule = RANGES[key];
    if (typeof v !== 'number' || Number.isNaN(v)) {
      errors[key] = '请输入数字。';
      continue;
    }
    if (rule.integer && !Number.isInteger(v)) {
      errors[key] = '请填写整数。';
      continue;
    }
    if (v < rule.min || v > rule.max) {
      needsConfirmation.push(key);
    }
  }

  const hasIndicator = indicators.some((k) => (input[k] ?? null) !== null);
  const symptoms = input.symptoms ?? [];
  if (!hasIndicator && symptoms.length === 0) {
    errors.form = '请至少填写一项指标，或勾选一项不舒服的症状。';
  }

  // 血压：舒张压必须低于收缩压（仅当两者都有值时）
  if (input.sys != null && input.dia != null && !errors.sys && !errors.dia && input.dia >= input.sys) {
    errors.dia = '舒张压应低于收缩压，请检查数值。';
  }

  // 症状代码合法、不重复、none 互斥
  if (symptoms.some((c) => !SYMPTOM_CODES.includes(c))) {
    errors.symptoms = '症状代码无效。';
  } else if (new Set(symptoms).size !== symptoms.length) {
    errors.symptoms = '症状不能重复选择。';
  } else if (symptoms.includes('none') && symptoms.length > 1) {
    errors.symptoms = '"今日无以上不适"不能与其他症状同时选择。';
  }

  const note = input.note ?? '';
  if (note.length > NOTE_MAX) errors.note = `备注最多 ${NOTE_MAX} 字。`;
  const symptomOther = input.symptomOther ?? '';
  if (symptomOther.length > SYMPTOM_OTHER_MAX) {
    errors.symptomOther = `其他症状描述最多 ${SYMPTOM_OTHER_MAX} 字。`;
  }

  if (opts.now && input.measuredAt) {
    const t = Date.parse(input.measuredAt);
    if (t - opts.now.getTime() > CLOCK_SKEW_MS) {
      errors.measuredAt = '测量时间不能晚于当前时间 5 分钟以上。';
    }
  }

  if (input.strokeOnsetAt && input.measuredAt) {
    if (Date.parse(input.strokeOnsetAt) > Date.parse(input.measuredAt)) {
      errors.strokeOnsetAt = '开始时间不能晚于测量时间。';
    }
  }

  // 超出合理范围的字段，且用户未确认，则需要确认（由调用方决定是否显示）
  const confirmed = input.valueConfirmed === true;
  const pending = confirmed ? [] : needsConfirmation;

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    needsConfirmation: pending,
  };
}

/**
 * 由已通过校验的输入构建记录（03 §2.1）。
 * 只保留当前症状相关的字段（strokeOnsetAt 仅在勾选卒中表现时保留）。
 */
export function buildRecord(input, { now, id, alerts = [], thresholdsSnapshot = {} }) {
  const measuredAt = input.measuredAt ?? toLocalIso(now);
  const symptoms = input.symptoms ?? [];
  const stroke = symptoms.includes('stroke_signs');
  const rec = {
    id,
    measuredAt,
    period: input.period ?? periodOf(new Date(measuredAt)),
    sys: input.sys ?? null,
    dia: input.dia ?? null,
    hr: input.hr ?? null,
    weight: input.weight ?? null,
    temp: input.temp ?? null,
    symptoms: [...symptoms],
    strokeOnsetAt: stroke ? input.strokeOnsetAt ?? null : null,
    // 仅当存在超范围数值且用户已确认时为 true（03 §2.1）
    valueConfirmed: input.valueConfirmed === true && hasOutOfRange(input),
    lastRevision: null,
    symptomOther: symptoms.includes('other') ? input.symptomOther ?? '' : '',
    recorder: input.recorder ?? 'patient',
    note: input.note ?? '',
    alerts,
    thresholdsSnapshot,
    createdAt: toLocalIso(now),
    updatedAt: toLocalIso(now),
  };
  return rec;
}

/** 可编辑字段（03 §2.1 lastRevision 结构所列的字段） */
const EDITABLE = ['measuredAt', 'sys', 'dia', 'hr', 'weight', 'temp', 'symptoms', 'symptomOther', 'strokeOnsetAt', 'recorder', 'note'];

const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * 编辑记录（FR-RECORD-03、03 §2.2）。
 * - 仅当可编辑字段真的变化时：lastRevision = 编辑前的快照（覆盖旧值），updatedAt = now；
 * - 无变化（仅保存）：原样返回，lastRevision 与 updatedAt 都不变。
 * 调用方负责重新评估预警并写回 alerts（见 core/entry.js）。
 */
export function applyEdit(record, changes, { now }) {
  const next = { ...record, ...changes };
  const changed = EDITABLE.some((k) => !sameValue(record[k], next[k]));
  if (!changed) return record;
  const snapshot = { at: now, ...Object.fromEntries(EDITABLE.map((k) => [k, record[k] ?? null])) };
  return { ...next, lastRevision: snapshot, updatedAt: now };
}
