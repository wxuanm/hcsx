// 记录列表（FR-RECORD-01 迭代 2 最小版：倒序，最近 60 条；文本一律 textContent，SEC-05）。
import { formatLocalDateTime } from '../core/dates.js';

const PERIOD_LABEL = { morning: '早', noon: '午', evening: '晚' };
const SYMPTOM_LABEL = {
  none: '今日无以上不适',
  dyspnea: '气短/憋气',
  edema: '下肢水肿',
  dizziness: '头晕/黑矇',
  syncope: '晕厥',
  chest_pain: '胸痛/胸闷',
  palpitation: '心悸/心跳不齐',
  puncture_site: '穿刺口异常',
  bleeding: '出血',
  stroke_signs: '肢体无力/口歪/说话不清',
  other: '其他',
};
const LEVEL_TEXT = { urgent: '紧急', contact: '建议联系医生', notice: '留意' };

/** 一条记录的摘要文本（各项用中文标签，不使用临床缩写） */
export function summarize(r) {
  const parts = [];
  if (r.sys != null || r.dia != null) {
    parts.push(`血压 ${r.sys ?? '—'}/${r.dia ?? '—'}`);
  }
  if (r.hr != null) parts.push(`心率 ${r.hr}`);
  if (r.weight != null) parts.push(`体重 ${r.weight.toFixed(1)} kg`);
  if (r.temp != null) parts.push(`体温 ${r.temp.toFixed(1)} ℃`);
  return parts.join('  ·  ');
}

/** @param {HTMLElement} list  @param {object[]} records 按测量时间升序 */
export function renderRecords(list, records) {
  const newestFirst = records.slice().reverse().slice(0, 60);
  list.replaceChildren(
    ...newestFirst.map((r) => {
      const li = document.createElement('li');
      li.className = 'record';

      const head = document.createElement('div');
      head.className = 'record-head';
      const when = document.createElement('span');
      when.className = 'record-when';
      when.textContent = `${formatLocalDateTime(r.measuredAt)}（${PERIOD_LABEL[r.period] ?? ''}）`;
      head.append(when);
      if (r.alerts && r.alerts.length > 0) {
        const top = r.alerts.find((a) => a.level === 'urgent') ?? r.alerts.find((a) => a.level === 'contact') ?? r.alerts[0];
        const badge = document.createElement('span');
        badge.className = `badge level-${top.level}`;
        badge.textContent = LEVEL_TEXT[top.level];
        head.append(badge);
      }

      const body = document.createElement('div');
      body.className = 'record-value';
      body.textContent = summarize(r);

      li.append(head, body);
      const syms = (r.symptoms ?? []).filter((c) => c !== 'none').map((c) => SYMPTOM_LABEL[c]);
      if ((r.symptoms ?? []).includes('none')) {
        const none = document.createElement('div');
        none.className = 'record-sym muted';
        none.textContent = SYMPTOM_LABEL.none;
        li.append(none);
      } else if (syms.length > 0) {
        const sym = document.createElement('div');
        sym.className = 'record-sym';
        sym.textContent = `症状：${syms.join('、')}`;
        li.append(sym);
      }
      return li;
    }),
  );
}
