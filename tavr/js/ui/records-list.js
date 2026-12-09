// 记录列表（FR-RECORD-01/02/03/04；05 §5）。用户文本一律 textContent（SEC-05）。
// 展开后显示全部字段、症状、预警，以及 [编辑] [删除]；删除为页面内二次确认（FR-RECORD-04）。
import { formatLocalDateTime, localDateKey } from '../core/dates.js';

const PERIOD_LABEL = { morning: '早', noon: '午', evening: '晚' };
const SYMPTOM_LABEL = {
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
};
const LEVEL_TEXT = { urgent: '紧急', contact: '建议联系医生', notice: '留意' };
const NAMES = { sys: '收缩压', dia: '舒张压', hr: '心率', weight: '体重', temp: '体温' };
const UNITS = { sys: 'mmHg', dia: 'mmHg', hr: '次/分', weight: 'kg', temp: '℃' };
const INDICATOR_KEYS = ['sys', 'dia', 'hr', 'weight', 'temp'];
const MAX_ROWS = 60;

/** 一条记录的摘要文本（中文标签，不使用临床缩写） */
export function summarize(r) {
  const parts = [];
  if (r.sys != null || r.dia != null) parts.push(`血压 ${r.sys ?? '—'}/${r.dia ?? '—'}`);
  if (r.hr != null) parts.push(`心率 ${r.hr}`);
  if (r.weight != null) parts.push(`体重 ${r.weight.toFixed(1)} kg`);
  if (r.temp != null) parts.push(`体温 ${r.temp.toFixed(1)} ℃`);
  return parts.join('  ·  ');
}

/** 修改前的数值（lastRevision）的摘要 */
export function summarizeRevision(rev) {
  if (!rev) return '';
  return summarize(rev) || '（无指标）';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function topLevel(alerts) {
  if (!alerts || alerts.length === 0) return null;
  return alerts.find((a) => a.level === 'urgent') ?? alerts.find((a) => a.level === 'contact') ?? alerts[0];
}

/** 展开区：全部字段、症状、预警、备注、修改前数值，以及编辑 / 删除 */
function detailPanel(r, handlers) {
  const box = el('div', 'record-detail');

  const fields = el('dl', 'detail-fields');
  for (const k of INDICATOR_KEYS) {
    if (r[k] == null) continue;
    fields.append(el('dt', null, NAMES[k]), el('dd', null, `${r[k]} ${UNITS[k]}`));
  }
  fields.append(el('dt', null, '记录人'), el('dd', null, r.recorder === 'family' ? '家属' : '患者本人'));
  box.append(fields);

  const syms = r.symptoms ?? [];
  const symText = syms.includes('none')
    ? SYMPTOM_LABEL.none
    : syms.length === 0
      ? '未询问'
      : syms
          .map((c) => (c === 'other' && r.symptomOther ? `其他（${r.symptomOther}）` : SYMPTOM_LABEL[c]))
          .join('、');
  box.append(el('p', 'detail-line', `症状：${symText}`));
  if (r.strokeOnsetAt) {
    box.append(el('p', 'detail-line', `开始时间：${formatLocalDateTime(r.strokeOnsetAt)}`));
  }

  if (r.alerts && r.alerts.length > 0) {
    const ul = el('ul', 'detail-alerts');
    for (const a of r.alerts) {
      const li = el('li', `level-${a.level}`);
      li.append(el('span', 'badge', LEVEL_TEXT[a.level]), el('span', null, a.message));
      ul.append(li);
    }
    box.append(ul);
  }

  if (r.note) box.append(el('p', 'detail-line', `备注：${r.note}`));

  if (r.lastRevision) {
    const rev = el('div', 'revision');
    rev.append(el('p', 'detail-line', `修改前的数值（${formatLocalDateTime(r.lastRevision.at)}）`));
    const shown = el('p', 'revision-value', summarizeRevision(r.lastRevision));
    shown.hidden = true;
    const toggle = el('button', 'secondary small', '查看修改前');
    toggle.type = 'button';
    toggle.addEventListener('click', () => {
      shown.hidden = !shown.hidden;
      toggle.textContent = shown.hidden ? '查看修改前' : '收起';
    });
    rev.append(toggle, shown);
    box.append(rev);
  }

  const actions = el('div', 'record-actions');
  const edit = el('button', 'primary small', '编辑');
  edit.type = 'button';
  edit.addEventListener('click', () => handlers.onEdit(r.id));
  const del = el('button', 'secondary small', '删除');
  del.type = 'button';
  del.addEventListener('click', () => askDelete(box, r, handlers));
  actions.append(edit, del);
  box.append(actions);
  return box;
}

/** 页面内二次确认（不用 confirm()，05 §1） */
function askDelete(box, r, handlers) {
  const existing = box.querySelector('[role="region"][aria-label="确认删除"]');
  if (existing) return;
  const panel = el('div', 'panel');
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', '确认删除');
  panel.append(el('p', 'panel-title', '确定删除这条记录吗？'));
  const row = el('div', 'panel-actions');
  const yes = el('button', 'primary small', '删除');
  yes.type = 'button';
  yes.addEventListener('click', () => handlers.onDelete(r.id));
  const no = el('button', 'secondary small', '取消');
  no.type = 'button';
  no.addEventListener('click', () => panel.remove());
  row.append(yes, no);
  panel.append(row);
  box.append(panel);
}

/**
 * @param {HTMLElement} list
 * @param {object[]} records 按测量时间升序
 * @param {{ onEdit: (id: string) => void, onDelete: (id: string) => void }} handlers
 */
export function renderRecords(list, records, handlers = { onEdit() {}, onDelete() {} }) {
  const newestFirst = records.slice().reverse().slice(0, MAX_ROWS);
  let lastDay = null;
  const items = [];
  for (const r of newestFirst) {
    const day = localDateKey(r.measuredAt);
    if (day !== lastDay) {
      items.push(el('li', 'day-heading', day));
      lastDay = day;
    }
    const li = el('li', 'record');
    const head = el('div', 'record-head');
    head.append(el('span', 'record-when', `${formatLocalDateTime(r.measuredAt)}（${PERIOD_LABEL[r.period] ?? ''}）`));
    const top = topLevel(r.alerts);
    if (top) head.append(el('span', `badge level-${top.level}`, LEVEL_TEXT[top.level]));
    if (r.lastRevision) head.append(el('span', 'badge edited', '已修改'));
    li.append(head);

    const summary = el('div', 'record-value', summarize(r));
    li.append(summary);

    const syms = r.symptoms ?? [];
    if (syms.includes('none')) {
      li.append(el('div', 'record-sym muted', SYMPTOM_LABEL.none));
    } else if (syms.length > 0) {
      const names = syms.map((c) => SYMPTOM_LABEL[c]).filter(Boolean);
      li.append(el('div', 'record-sym', `症状：${names.join('、')}`));
    }

    const toggle = el('button', 'secondary small', '展开');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    const detail = detailPanel(r, handlers);
    detail.hidden = true;
    toggle.addEventListener('click', () => {
      detail.hidden = !detail.hidden;
      toggle.textContent = detail.hidden ? '展开' : '收起';
      toggle.setAttribute('aria-expanded', String(!detail.hidden));
    });
    li.append(toggle, detail);
    items.push(li);
  }
  list.replaceChildren(...items);
}
