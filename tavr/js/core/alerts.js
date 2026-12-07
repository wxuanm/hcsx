// 预警规则引擎（02 文档，纯函数，不依赖 DOM / IndexedDB / 当前时间）
// evaluate(record, history, thresholds) → Alert[]（02 §2）
import { calendarDaysBetween, localDateKey } from './dates.js';
import { DEFAULT_THRESHOLDS } from './thresholds.js';

const LEVEL_ORDER = { urgent: 0, contact: 1, notice: 2 };

const round1 = (n) => Math.round(n * 10) / 10;
const fmt1 = (n) => n.toFixed(1);

/** 症状 → 规则（02 §4）。other / none 不产生预警。 */
const SYMPTOM_RULES = {
  syncope: { ruleId: 'AR-SYM-01', level: 'urgent', text: '出现晕厥。TAVR 术后晕厥可能与心律失常有关，建议立即就医或拨打 120。' },
  chest_pain: { ruleId: 'AR-SYM-02', level: 'urgent', text: '出现胸痛或胸闷。如持续不缓解，建议立即就医或拨打 120。' },
  stroke_signs: { ruleId: 'AR-SYM-03', level: 'urgent', text: '出现疑似卒中表现。建议立即拨打 120，并记下症状开始的时间。' },
  dyspnea: { ruleId: 'AR-SYM-04', level: 'contact', text: '出现气短。建议联系医生；如突然加重、不能平躺或夜间憋醒，请立即就医。' },
  dizziness: { ruleId: 'AR-SYM-05', level: 'contact', text: '出现头晕或眼前发黑。注意防跌倒，建议联系医生，必要时做心电图。' },
  palpitation: { ruleId: 'AR-SYM-06', level: 'contact', text: '出现心悸或心跳不齐。建议联系医生，必要时做心电图。' },
  puncture_site: { ruleId: 'AR-SYM-07', level: 'contact', text: '穿刺口出现红肿、渗液、硬块或出血。建议联系医生检查；如大量出血或迅速肿胀，请立即就医。' },
  bleeding: { ruleId: 'AR-SYM-08', level: 'contact', text: '出现出血。服用抗血小板或抗凝药时需要注意，建议联系医生；如黑便、呕血或出血不止，请立即就医。' },
  edema: { ruleId: 'AR-SYM-09', level: 'notice', text: '出现下肢水肿。建议记录体重变化，如水肿加重或体重增加，请联系医生。' },
};

const alert = (ruleId, level, metric, message, value = null, threshold = null) => ({
  ruleId,
  level,
  metric,
  message,
  value,
  threshold,
});

/**
 * 同一方向的规则互相抑制（02 §2）：只保留最高级别；级别相同保留规则编号较小者。
 * 方向分组：心率偏低 / 心率偏高 / 血压偏高（含趋势）/ 血压偏低 / 体重增加 / 体重下降 / 体温偏高 / 体温偏低。
 * 症状类（每条独立）不参与抑制。
 */
const DIRECTION_GROUPS = [
  ['AR-HR-01', 'AR-HR-02'],
  ['AR-HR-03', 'AR-HR-04'],
  ['AR-BP-01', 'AR-BP-03', 'AR-BP-04'],
  ['AR-BP-02'],
  ['AR-WT-01', 'AR-WT-02'],
  ['AR-WT-03'],
  ['AR-TEMP-01', 'AR-TEMP-02', 'AR-TEMP-03'],
  ['AR-TEMP-04'],
];

function suppressSameDirection(alerts) {
  const byId = new Map(alerts.map((a) => [a.ruleId, a]));
  const drop = new Set();
  for (const group of DIRECTION_GROUPS) {
    const present = group.map((id) => byId.get(id)).filter(Boolean);
    if (present.length < 2) continue;
    present.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.ruleId.localeCompare(b.ruleId));
    for (const loser of present.slice(1)) drop.add(loser.ruleId);
  }
  return alerts.filter((a) => !drop.has(a.ruleId));
}

/** 输出排序：级别 urgent > contact > notice，同级按规则编号（T-ALERT-21） */
function sortAlerts(alerts) {
  return [...alerts].sort(
    (a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.ruleId.localeCompare(b.ruleId),
  );
}

function heartRate(hr, t) {
  if (hr == null) return [];
  if (hr < t['hr.urgentLow']) {
    return [alert('AR-HR-01', 'urgent', 'hr', `心率 ${hr} 次/分，低于 ${t['hr.urgentLow']}。建议立即就医或拨打 120。`, hr, t['hr.urgentLow'])];
  }
  if (hr < t['hr.low']) {
    return [alert('AR-HR-02', 'contact', 'hr', `心率 ${hr} 次/分，低于 ${t['hr.low']}。TAVR 术后可能出现传导阻滞，建议尽快联系医生，并做心电图检查。`, hr, t['hr.low'])];
  }
  if (hr > t['hr.veryHigh']) {
    return [alert('AR-HR-03', 'contact', 'hr', `心率 ${hr} 次/分，高于 ${t['hr.veryHigh']}。建议休息 10 分钟后再测一次，仍偏高请联系医生。`, hr, t['hr.veryHigh'])];
  }
  if (hr > t['hr.high']) {
    return [alert('AR-HR-04', 'notice', 'hr', `心率 ${hr} 次/分，高于 ${t['hr.high']}。建议休息后再测。`, hr, t['hr.high'])];
  }
  return [];
}

function bloodPressureSingle(rec, t) {
  const { sys, dia } = rec;
  const out = [];
  if ((sys != null && sys >= t['bp.sysVeryHigh']) || (dia != null && dia >= t['bp.diaVeryHigh'])) {
    out.push(alert('AR-BP-01', 'contact', 'bp',
      `血压 ${sys ?? '—'}/${dia ?? '—'} mmHg，明显偏高。建议静坐 5 分钟后复测；仍偏高请当天联系医生。如伴有胸痛、头痛剧烈、肢体无力，请立即就医。`,
      sys ?? dia, t['bp.sysVeryHigh']));
  }
  if (sys != null && sys < t['bp.sysLow']) {
    out.push(alert('AR-BP-02', 'contact', 'bp',
      `收缩压 ${sys} mmHg，低于 ${t['bp.sysLow']}。注意防跌倒，建议联系医生评估降压药或利尿剂用量。`,
      sys, t['bp.sysLow']));
  }
  if ((sys != null && sys >= t['bp.sysHigh']) || (dia != null && dia >= t['bp.diaHigh'])) {
    out.push(alert('AR-BP-03', 'notice', 'bp',
      `血压 ${sys ?? '—'}/${dia ?? '—'} mmHg，高于当前设置的参考值 ${t['bp.sysHigh']}/${t['bp.diaHigh']}。建议静坐后复测，继续观察。`,
      sys ?? dia, t['bp.sysHigh']));
  }
  return out;
}

/** 某条血压记录是否满足 AR-BP-03 条件（偏高） */
const isHighBp = (r, t) =>
  (r.sys != null && r.sys >= t['bp.sysHigh']) || (r.dia != null && r.dia >= t['bp.diaHigh']);

function bloodPressureTrend(rec, history, t) {
  if (rec.sys == null && rec.dia == null) return [];
  // 按本地日期分组：只要当天有一条满足 AR-BP-03 即算偏高（T-ALERT-11）
  const highDays = new Set(
    [...history, rec]
      .filter((r) => r.sys != null || r.dia != null)
      .filter((r) => isHighBp(r, t))
      .map((r) => localDateKey(r.measuredAt)),
  );
  if (!isHighBp(rec, t)) return [];
  const today = localDateKey(rec.measuredAt);
  const n = t['bp.consecutiveDays'];
  // 从今天往前数连续偏高的自然日，日期必须相邻
  let streak = 1;
  let cursor = today;
  for (;;) {
    const prev = previousDay(cursor);
    if (!highDays.has(prev)) break;
    streak += 1;
    cursor = prev;
  }
  if (streak < n) return [];
  return [alert('AR-BP-04', 'contact', 'bp',
    `已连续 ${streak} 天血压高于当前设置的参考值。建议联系医生评估用药。`,
    streak, n)];
}

function previousDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d - 1));
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(x.getUTCDate()).padStart(2, '0')}`;
}

/** 体重基准集合：history 中窗口内、测量时间早于本次、有体重值的记录（03.3） */
function weightBaseline(rec, history, days) {
  const today = localDateKey(rec.measuredAt);
  const tMs = Date.parse(rec.measuredAt);
  return history.filter((h) => {
    if (h.weight == null) return false;
    if (Date.parse(h.measuredAt) >= tMs) return false;
    const diff = calendarDaysBetween(h.measuredAt, rec.measuredAt);
    return diff >= 0 && diff <= days && localDateKey(h.measuredAt) <= today;
  });
}

function weightRules(rec, history, t) {
  if (rec.weight == null) return [];
  const out = [];
  const b3 = weightBaseline(rec, history, 3);
  const b7 = weightBaseline(rec, history, 7);

  if (b3.length > 0) {
    const min3 = Math.min(...b3.map((h) => h.weight));
    const max3 = Math.max(...b3.map((h) => h.weight));
    const gain3 = round1(rec.weight - min3);
    const drop3 = round1(rec.weight - max3);
    if (gain3 >= t['wt.gain3d']) {
      out.push(alert('AR-WT-01', 'contact', 'weight',
        `体重 3 天内增加 ${fmt1(gain3)} kg（≥ ${fmt1(t['wt.gain3d'])}）。可能有液体潴留，建议联系医生。请留意是否有气短、下肢水肿。`,
        gain3, t['wt.gain3d']));
    }
    if (drop3 <= -t['wt.loss3d']) {
      out.push(alert('AR-WT-03', 'notice', 'weight',
        `体重 3 天内下降 ${fmt1(-drop3)} kg。如在服用利尿剂，建议注意是否乏力、头晕，必要时联系医生。`,
        -drop3, t['wt.loss3d']));
    }
  }
  if (b7.length > 0) {
    const min7 = Math.min(...b7.map((h) => h.weight));
    const gain7 = round1(rec.weight - min7);
    if (gain7 >= t['wt.gain7d']) {
      out.push(alert('AR-WT-02', 'contact', 'weight',
        `体重 7 天内增加 ${fmt1(gain7)} kg（≥ ${fmt1(t['wt.gain7d'])}）。可能有液体潴留，建议联系医生。`,
        gain7, t['wt.gain7d']));
    }
  }
  return out;
}

function temperature(temp, t) {
  if (temp == null) return [];
  if (temp >= t['temp.urgent']) {
    return [alert('AR-TEMP-01', 'urgent', 'temp', `体温 ${fmt1(temp)} ℃，高热。人工瓣膜术后发热需要尽快排查感染，建议立即就医。`, temp, t['temp.urgent'])];
  }
  if (temp >= t['temp.contact']) {
    return [alert('AR-TEMP-02', 'contact', 'temp', `体温 ${fmt1(temp)} ℃，发热。人工瓣膜术后发热需要排查感染，建议当天联系医生或就诊，不要自行服用抗生素。`, temp, t['temp.contact'])];
  }
  if (temp >= t['temp.notice']) {
    return [alert('AR-TEMP-03', 'notice', 'temp', `体温 ${fmt1(temp)} ℃，略高。建议 1–2 小时后复测，并检查穿刺口有无红肿。`, temp, t['temp.notice'])];
  }
  if (temp < t['temp.low']) {
    return [alert('AR-TEMP-04', 'notice', 'temp', `体温 ${fmt1(temp)} ℃，偏低。建议确认测量方法是否正确并复测。`, temp, t['temp.low'])];
  }
  return [];
}

function symptomRules(symptoms) {
  return symptoms
    .filter((code) => code !== 'none' && code !== 'other' && SYMPTOM_RULES[code])
    .map((code) => {
      const r = SYMPTOM_RULES[code];
      return alert(r.ruleId, r.level, 'symptom', r.text);
    });
}

/**
 * 评估一条记录的全部预警（02 §2）。
 * @param {object} rec      本次（新建或编辑后的）记录
 * @param {object[]} history 其他记录（不含 rec 自身；本函数也会忽略与 rec.id 相同的项）
 * @param {object} [thresholds] 默认 DEFAULT_THRESHOLDS
 */
export function evaluate(rec, history = [], thresholds = DEFAULT_THRESHOLDS) {
  const others = history.filter((h) => h.id !== rec.id);
  const t = thresholds;
  const alerts = [
    ...heartRate(rec.hr, t),
    ...bloodPressureSingle(rec, t),
    ...bloodPressureTrend(rec, others, t),
    ...weightRules(rec, others, t),
    ...temperature(rec.temp, t),
    ...symptomRules(rec.symptoms ?? []),
  ];
  return sortAlerts(suppressSameDirection(alerts));
}
