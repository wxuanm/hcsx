// 设置模型（03 §3、02 §5、FR-SET-01~04、FR-ALERT-05）。纯函数，不碰 DOM / IndexedDB。
import { DEFAULT_THRESHOLDS } from './thresholds.js';

export const SCHEMA_VERSION = 1;

/** 界面字号档（FR-SET-04、03 §3）：标准 / 大（默认）/ 特大 */
export const FONT_SCALES = Object.freeze(['normal', 'large', 'xlarge']);

/** 02 §5 可调范围（设置页输入的合法区间） */
export const THRESHOLD_RANGES = Object.freeze({
  'hr.urgentLow': { min: 30, max: 60 },
  'hr.low': { min: 35, max: 80 },
  'hr.high': { min: 80, max: 140 },
  'hr.veryHigh': { min: 90, max: 180 },
  'bp.sysHigh': { min: 110, max: 180 },
  'bp.diaHigh': { min: 60, max: 110 },
  'bp.sysVeryHigh': { min: 150, max: 220 },
  'bp.diaVeryHigh': { min: 90, max: 140 },
  'bp.sysLow': { min: 70, max: 120 },
  'bp.consecutiveDays': { min: 2, max: 7 },
  'wt.gain3d': { min: 0.5, max: 5.0 },
  'wt.gain7d': { min: 1.0, max: 8.0 },
  'wt.loss3d': { min: 0.5, max: 5.0 },
  'temp.notice': { min: 37.0, max: 38.0 },
  'temp.contact': { min: 37.5, max: 39.0 },
  'temp.urgent': { min: 38.5, max: 40.5 },
  'temp.low': { min: 34.0, max: 36.5 },
});

/** 02 §5 一致性约束（每条：键列表，要求严格递增或递减关系） */
const ORDER_RULES = [
  ['hr.urgentLow', 'hr.low'],
  ['hr.low', 'hr.high'],
  ['hr.high', 'hr.veryHigh'],
  ['bp.sysLow', 'bp.sysHigh'],
  ['bp.sysHigh', 'bp.sysVeryHigh'],
  ['bp.diaHigh', 'bp.diaVeryHigh'],
  ['temp.low', 'temp.notice'],
  ['temp.notice', 'temp.contact'],
  ['temp.contact', 'temp.urgent'],
];
/** 非严格约束：wt.gain3d ≤ wt.gain7d（等于允许） */
const NON_STRICT_RULES = [['wt.gain3d', 'wt.gain7d']];

const RULE_MESSAGES = {
  'hr.urgentLow': '心率紧急下限应低于心率偏低阈值。',
  'hr.low': '心率偏低阈值应高于紧急下限，并低于心率偏高阈值。',
  'hr.high': '心率偏高阈值应低于心率很高阈值。',
  'bp.sysLow': '收缩压偏低阈值应低于收缩压偏高阈值。',
  'bp.sysHigh': '收缩压偏高阈值应低于收缩压明显偏高阈值。',
  'bp.diaHigh': '舒张压偏高阈值应低于舒张压明显偏高阈值。',
  'temp.low': '体温偏低阈值应低于留意阈值。',
  'temp.notice': '体温留意阈值应低于联系医生阈值。',
  'temp.contact': '体温联系医生阈值应低于高热阈值。',
  'wt.gain3d': '3 天增加阈值不应大于 7 天增加阈值。',
};

const thresholdsFromDefaults = () =>
  Object.fromEntries(Object.entries(DEFAULT_THRESHOLDS).map(([k, v]) => [k, { value: v, source: 'default' }]));

/** 03 §3 默认设置 */
export function defaultSettings() {
  return {
    schemaVersion: SCHEMA_VERSION,
    patient: {
      name: '',
      birthYear: null,
      sex: '',
      surgeryDate: null,
      valveType: '',
      pacemaker: false,
      pacemakerLowerRate: null,
      lastVisitDate: null,
      nextVisitDate: null,
    },
    medications: [],
    thresholds: thresholdsFromDefaults(),
    questionsForDoctor: '',
    ui: { fontScale: 'large', lastRecorder: 'patient' },
  };
}

/**
 * 读取存储中的设置：缺失的阈值键用默认值补齐，其余保持不变（T-MODEL-11）。
 * 存储为空（undefined/null）时返回完整默认设置。
 */
export function normalizeSettings(stored) {
  const base = defaultSettings();
  if (!stored || typeof stored !== 'object') return base;
  const thresholds = { ...base.thresholds };
  for (const key of Object.keys(DEFAULT_THRESHOLDS)) {
    const v = stored.thresholds?.[key];
    if (v && typeof v.value === 'number') {
      thresholds[key] = { value: v.value, source: v.source === 'doctor' ? 'doctor' : 'default' };
    }
  }
  return {
    ...base,
    ...stored,
    patient: { ...base.patient, ...(stored.patient ?? {}) },
    medications: Array.isArray(stored.medications) ? stored.medications : [],
    ui: { ...base.ui, ...(stored.ui ?? {}), fontScale: FONT_SCALES.includes(stored.ui?.fontScale) ? stored.ui.fontScale : base.ui.fontScale },
    thresholds,
  };
}

/** 只取阈值数值，供规则引擎使用（02 §5） */
export function thresholdsOnly(settings) {
  return Object.fromEntries(Object.entries(settings.thresholds).map(([k, v]) => [k, v.value]));
}

/**
 * 校验阈值（02 §5）：可调范围 + 一致性约束。
 * 返回 { ok, errors: { [key]: message } }。
 */
export function validateThresholds(values) {
  const errors = {};
  for (const [key, range] of Object.entries(THRESHOLD_RANGES)) {
    const v = values[key];
    if (typeof v !== 'number' || Number.isNaN(v)) {
      errors[key] = '请输入数字。';
    } else if (v < range.min || v > range.max) {
      errors[key] = `可设置的范围是 ${range.min}–${range.max}。`;
    }
  }
  for (const [a, b] of ORDER_RULES) {
    if (errors[a] || errors[b]) continue;
    if (!(values[a] < values[b])) {
      errors[b] = errors[b] ?? RULE_MESSAGES[a] ?? '阈值之间的大小关系不正确。';
    }
  }
  for (const [a, b] of NON_STRICT_RULES) {
    if (errors[a] || errors[b]) continue;
    if (!(values[a] <= values[b])) {
      errors[a] = RULE_MESSAGES[a];
    }
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

/**
 * 一键应用起搏器建议（FR-ALERT-05、02 §3.1）：hr.low = 起搏下限 − 5。
 * 只修改数值，来源 source 保持不变。未装起搏器或未填下限则不做任何改动。
 */
export function applyPacemakerSuggestion(settings) {
  const { pacemaker, pacemakerLowerRate } = settings.patient;
  if (!pacemaker || pacemakerLowerRate == null) return settings;
  const current = settings.thresholds['hr.low'];
  return {
    ...settings,
    thresholds: {
      ...settings.thresholds,
      'hr.low': { ...current, value: pacemakerLowerRate - 5 },
    },
  };
}

/** 恢复默认（FR-ALERT-05）：数值与来源都回到默认，其他设置不变 */
export function restoreDefaults(settings) {
  return { ...settings, thresholds: thresholdsFromDefaults() };
}
