// 记录模型：规范化、校验、构建（纯函数；03 §2）
// 迭代 1 仅包含收缩压；其余字段在后续迭代加入。
import { periodOf, toLocalIso } from './dates.js';

/** 03 §2.2 合理录入范围：超出则需二次确认（FR-ENTRY-07） */
export const SYS_RANGE = Object.freeze({ min: 50, max: 260 });

/**
 * 将用户输入的文本规范化为数字（03 §2.2：全角数字与全角小数点转半角）。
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

/**
 * 校验录入输入。返回 `{ ok, errors, needsConfirmation }`（03 §2.2）。
 * ok=false 为硬性错误；needsConfirmation 非空表示超出合理范围，需用户确认后方可保存。
 */
export function validate(input) {
  const errors = {};
  const needsConfirmation = [];
  const sys = input.sys ?? null;

  if (sys === null) {
    errors.form = '请至少填写一项指标。';
  } else if (!Number.isInteger(sys)) {
    errors.sys = '收缩压请填写整数。';
  } else if (sys < SYS_RANGE.min || sys > SYS_RANGE.max) {
    needsConfirmation.push('sys');
  }

  return { ok: Object.keys(errors).length === 0, errors, needsConfirmation };
}

/** 由已通过校验的输入构建记录（03 §2.1 字段；迭代 1 中未录入的字段取默认值） */
export function buildRecord(input, { now, id }) {
  const measuredAt = toLocalIso(now);
  return {
    id,
    measuredAt,
    period: periodOf(now),
    sys: input.sys ?? null,
    dia: null,
    hr: null,
    weight: null,
    temp: null,
    symptoms: [],
    strokeOnsetAt: null,
    valueConfirmed: input.valueConfirmed === true,
    lastRevision: null,
    symptomOther: '',
    recorder: 'patient',
    note: '',
    alerts: [],
    thresholdsSnapshot: {},
    createdAt: measuredAt,
    updatedAt: measuredAt,
  };
}
