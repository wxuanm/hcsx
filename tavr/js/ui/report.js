// 就诊汇总页（05 §6、FR-REPORT-01~11）。所有数字由 core/stats.js 计算；仅用 DOM API 渲染（SEC-05）。
// 不使用"正常""异常""目标"等临床判定词（NFR-11）。
import {
  rangeFor,
  inRange,
  metricStats,
  periodStats,
  coverage,
  symptomCounts,
  attentionEvents,
  thresholdLines,
} from '../core/stats.js';
import { localDateKey, shiftDateKey } from '../core/dates.js';
import { renderChartCard } from './trend.js';
import { thresholdsOnly } from '../core/settings.js';
import { xTicks } from '../core/chart.js';

const SYMPTOM_LABEL = {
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
const PERIOD_LABEL = { morning: '早', noon: '午', evening: '晚' };
const METRICS = [
  { name: '收缩压', field: 'sys', unit: 'mmHg' },
  { name: '舒张压', field: 'dia', unit: 'mmHg' },
  { name: '心率', field: 'hr', unit: '次/分' },
  { name: '体重', field: 'weight', unit: 'kg' },
  { name: '体温', field: 'temp', unit: '℃' },
];

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const fmt = (v, unit) => (v == null ? '—' : `${v} ${unit}`);

/** 统计表的一行（某指标） */
function metricRow(name, s, unit) {
  const tr = el('tr');
  tr.append(
    el('td', null, name),
    el('td', null, String(s.count)),
    el('td', null, s.mean == null ? '—' : `${s.mean}`),
    el('td', null, s.max ? `${s.max.value}（${s.max.date.slice(5)}）` : '—'),
    el('td', null, s.min ? `${s.min.value}（${s.min.date.slice(5)}）` : '—'),
    el('td', null, String(s.over)),
  );
  tr.dataset.unit = unit;
  return tr;
}

/**
 * @param {object} deps
 * @param {HTMLElement} deps.root               #page-report
 * @param {() => Promise<object[]>} deps.listRecords
 * @param {() => Promise<object>} deps.loadSettings   当前设置（阈值来源、复诊日、患者信息）
 * @param {() => object} deps.thresholds
 * @param {() => Date} [deps.now]
 */
export function bindReport({ root, listRecords, loadSettings, now = () => new Date() }) {
  const body = root.querySelector('#report');
  const printBtn = root.querySelector('#print-report');
  const questions = root.querySelector('#questions');
  const printQuestions = root.querySelector('#report-questions-print');
  let rangeMode = 'default';

  root.querySelectorAll('input[name="reportRange"]').forEach((r) => {
    r.addEventListener('change', () => {
      if (r.checked) {
        rangeMode = r.value;
        render();
      }
    });
  });

  printBtn.addEventListener('click', () => {
    // 打印前同步"想问医生的问题"到打印区（打印时显示为普通文字）
    printQuestions.textContent = questions.value;
    window.print();
  });

  function currentRange(settings) {
    const today = now();
    if (rangeMode === 'default') return rangeFor({ lastVisitDate: settings.patient.lastVisitDate, today });
    const n = Number(rangeMode);
    const to = localDateKey(today);
    const d = new Date(today);
    d.setDate(d.getDate() - (n - 1));
    return { from: localDateKey(d), to, label: `最近 ${n} 天` };
  }

  async function render() {
    const [all, settings] = await Promise.all([listRecords(), loadSettings()]);
    const range = currentRange(settings);
    const recs = inRange(all, range);
    body.replaceChildren();

    body.append(header(settings, range));
    if (recs.length === 0) {
      body.append(el('p', 'muted', '此时间范围内没有记录。'));
      return;
    }

    body.append(statsTable(recs));
    body.append(thumbnails(recs, range, settings));
    body.append(coverageBlock(recs, range));
    body.append(symptomBlock(recs));
    body.append(thresholdBlock(recs, settings));
    body.append(attentionBlock(recs));
    body.append(
      el('p', 'footer-note', `本表由患者/家属居家自测记录生成，仅供参考。分组依据：按自然日（00:00 起算）。数据范围：${range.from} 至 ${range.to}，记录共 ${recs.length} 条。`),
    );
  }

  function header(settings, range) {
    const p = settings.patient;
    const wrap = el('div', 'report-head');
    wrap.append(el('h2', null, 'TAVR 术后居家监测汇总'));
    const lines = [
      `统计区间：${range.from} 至 ${range.to}（${range.label}）`,
      `姓名：${p.name || '—'}　出生年份：${p.birthYear ?? '—'}　性别：${sexLabel(p.sex)}`,
      `手术日期：${p.surgeryDate ?? '—'}${p.surgeryDate ? `（术后第 ${daysSince(p.surgeryDate)} 天）` : ''}　瓣膜：${p.valveType || '—'}　起搏器：${p.pacemaker ? '有' : '无'}`,
      `生成时间：${now().toLocaleString('zh-CN')}`,
    ];
    for (const l of lines) wrap.append(el('p', null, l));
    return wrap;
  }

  function statsTable(recs) {
    const table = el('table', 'report-table');
    table.id = 'report-table';
    const head = el('tr');
    for (const h of ['指标', '次数', '平均', '最高（日期）', '最低（日期）', '超出提示范围']) head.append(el('th', null, h));
    table.append(el('thead'));
    table.querySelector('thead').append(head);
    const tbody = el('tbody');
    for (const m of METRICS) {
      const s = metricStats(recs, m.field);
      tbody.append(metricRow(m.name, s, m.unit));
    }
    // 血压、心率另加早 / 午 / 晚（晨起）行（FR-REPORT-03）
    const sysP = periodStats(recs, 'sys');
    const diaP = periodStats(recs, 'dia');
    const hrP = periodStats(recs, 'hr');
    tbody.append(periodRow('血压·晨起', sysP.morning, diaP.morning, 'mmHg'));
    tbody.append(periodRow('心率·晨起', hrP.morning, null, '次/分'));
    table.append(tbody);
    const wrap = el('div', 'table-wrap');
    wrap.append(table);
    wrap.append(el('p', 'muted', `时段统计：早 ${countPeriod(recs, 'morning')} 条 · 午 ${countPeriod(recs, 'noon')} 条 · 晚 ${countPeriod(recs, 'evening')} 条`));
    return wrap;
  }

  function periodRow(name, a, b, unit) {
    const tr = el('tr');
    const text = b ? `${a.mean ?? '—'}/${b.mean ?? '—'}` : `${a.mean ?? '—'}`;
    tr.append(
      el('td', null, name),
      el('td', null, String(a.count)),
      el('td', null, text),
      el('td', null, a.max ? `${a.max.value}（${a.max.date.slice(5)}）` : '—'),
      el('td', null, a.min ? `${a.min.value}（${a.min.date.slice(5)}）` : '—'),
      el('td', null, String(a.over)),
    );
    tr.dataset.unit = unit;
    return tr;
  }

  /** 四张缩略图（FR-REPORT-04）：与趋势页同一绘图模块 */
  function thumbnails(recs, range, settings) {
    const grid = el('div', 'thumb-grid');
    const t = thresholdsOnly(settings);
    const ticks = xTicks({ from: range.from, to: range.to, span: '30d' });
    const cards = [
      { name: '血压', fields: ['sys', 'dia'], refLowKey: 'bp.sysLow', refHighKey: 'bp.sysHigh' },
      { name: '心率', fields: ['hr'], refLowKey: 'hr.low', refHighKey: 'hr.high' },
      { name: '体重', fields: ['weight'], refLowKey: null, refHighKey: null },
      { name: '体温', fields: ['temp'], refLowKey: 'temp.low', refHighKey: 'temp.notice' },
    ];
    for (const c of cards) {
      const card = renderChartCard(c, recs, t, ticks, range.from, range.to, { thumbnail: true });
      card.dataset.thumb = c.name;
      grid.append(card);
    }
    return grid;
  }

  function coverageBlock(recs, range) {
    const c = coverage(recs, range);
    const p = el('p', null, `数据覆盖：有记录 ${c.recordedDays} 天 · 缺测 ${c.totalDays - c.recordedDays} 天（${c.missingDates.length ? c.missingDates.map((d) => d.slice(5)).join('、') : '无'}）· 共 ${recs.length} 条记录`);
    p.dataset.coverage = 'true';
    return p;
  }

  function symptomBlock(recs) {
    const c = symptomCounts(recs);
    const parts = [`今日无以上不适 ${c.none}`, `未询问 ${c.unasked}`];
    for (const [code, label] of Object.entries(SYMPTOM_LABEL)) {
      if (c[code]) parts.push(`${label} ${c[code]}`);
    }
    const p = el('p', null, `症状统计：${parts.join(' · ')}`);
    p.dataset.symptoms = 'true';
    return p;
  }

  function thresholdBlock(recs, settings) {
    const lines = thresholdLines({ records: recs, currentSettings: settings });
    const doctor = lines.filter((l) => l.source === 'doctor').length;
    const p = el('p', null, `判定阈值：通用默认·未经医生确认（医嘱 ${doctor} 项），完整数值见设置页。`);
    p.dataset.thresholds = 'true';
    return p;
  }

  function attentionBlock(recs) {
    const wrap = el('div', 'attention');
    wrap.append(el('h3', null, '需关注事件'));
    const ul = el('ul', null);
    ul.id = 'attention-list';
    for (const ev of attentionEvents(recs)) {
      const li = el('li');
      li.textContent = `${ev.date.slice(5)} ${ev.time}  ${ev.text}`;
      ul.append(li);
    }
    if (ul.childNodes.length === 0) {
      wrap.append(el('p', 'muted', '本期没有需关注的事件。'));
    }
    wrap.append(ul);
    return wrap;
  }

  return { render };
}

function countPeriod(recs, p) {
  return recs.filter((r) => (r.period ?? '') === p).length;
}

function sexLabel(s) {
  return s === 'male' ? '男' : s === 'female' ? '女' : '—';
}

function daysSince(surgeryKey) {
  const [y, m, d] = surgeryKey.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d);
  const t = new Date();
  const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  return Math.round((today - start) / 86_400_000);
}
