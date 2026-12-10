// 设置页（迭代 4：05 §7、FR-SET-01~05、FR-ALERT-05）。
// 所有用户文本用 textContent 输出（SEC-05）。校验与数值逻辑在 core/settings.js，存储经注入的 repo。
import {
  validateThresholds,
  thresholdsOnly,
  applyPacemakerSuggestion,
  restoreDefaults,
} from '../core/settings.js';
import { settingsSummaries, patientOpenByDefault, FONT_LABEL } from '../core/settings-summary.js';

const THRESHOLD_LABELS = {
  'hr.urgentLow': ['心率紧急下限', '次/分'],
  'hr.low': ['心率偏低', '次/分'],
  'hr.high': ['心率偏高', '次/分'],
  'hr.veryHigh': ['心率很高', '次/分'],
  'bp.sysHigh': ['收缩压偏高', 'mmHg'],
  'bp.diaHigh': ['舒张压偏高', 'mmHg'],
  'bp.sysVeryHigh': ['收缩压明显偏高', 'mmHg'],
  'bp.diaVeryHigh': ['舒张压明显偏高', 'mmHg'],
  'bp.sysLow': ['收缩压偏低', 'mmHg'],
  'bp.consecutiveDays': ['连续偏高天数', '天'],
  'wt.gain3d': ['3 天增加', 'kg'],
  'wt.gain7d': ['7 天增加', 'kg'],
  'wt.loss3d': ['3 天下降', 'kg'],
  'temp.notice': ['体温留意', '℃'],
  'temp.contact': ['体温联系医生', '℃'],
  'temp.urgent': ['体温高热', '℃'],
  'temp.low': ['体温偏低', '℃'],
};

/** 阈值分组（05 §7）：心率 / 血压 / 体重 / 体温 */
const THRESHOLD_GROUPS = [
  ['心率', ['hr.urgentLow', 'hr.low', 'hr.high', 'hr.veryHigh']],
  ['血压', ['bp.sysHigh', 'bp.diaHigh', 'bp.sysVeryHigh', 'bp.diaVeryHigh', 'bp.sysLow', 'bp.consecutiveDays']],
  ['体重', ['wt.gain3d', 'wt.gain7d', 'wt.loss3d']],
  ['体温', ['temp.notice', 'temp.contact', 'temp.urgent', 'temp.low']],
];

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/**
 * @param {object} deps
 * @param {HTMLElement} deps.root         #page-settings
 * @param {{ load: () => Promise<object>, save: (s: object) => Promise<object> }} deps.settings
 * @param {(s: object) => void} deps.onChange   设置保存后通知（用于更新阈值缓存）
 * @param {string} deps.appVersion
 * @param {() => Promise<number>} deps.recordCount
 * @param {() => Promise<string|undefined>} deps.lastBackupAt
 * @param {() => Promise<string>} deps.persistLabel
 */
/** 字号档落到根元素（CSS 在 base.css 中按 data-font 调整；large 为默认，不加属性） */
export function applyFontScale(scale, doc = document) {
  if (scale === 'normal' || scale === 'xlarge') doc.documentElement.dataset.font = scale;
  else delete doc.documentElement.dataset.font;
}

export function bindSettingsPage(deps) {
  const { root, settings: repo, onChange, appVersion, recordCount, lastBackupAt, now = () => new Date() } = deps;
  let current = null;
  /** 首次进入设置页时按规则设定默认展开；之后保留用户的展开状态（保存后该卡不收起） */
  let initialized = false;
  const card = (key) => root.querySelector(`details[data-card="${key}"]`);

  /**
   * @param {{focus?: string}} [opts] focus：进入时需展开的卡片（如横幅 [去备份] → backup）
   */
  async function render(opts = {}) {
    current = await repo.load();
    root.querySelector('[data-section="patient"]').replaceChildren(...patientFields(current));
    root.querySelector('[data-section="thresholds"]').replaceChildren(...thresholdFields(current));
    root.querySelector('[data-section="meds"]').replaceChildren(...medFields(current));
    root.querySelector('[data-section="about"]').replaceChildren(...aboutFields(appVersion));
    bindFontScale(current);
    const count = await recordCount();
    const last = await lastBackupAt();
    root.querySelector('[data-section="backup-info"]').replaceChildren(
      el('p', 'muted', `记录总数：${count} 条`),
    );

    const sums = settingsSummaries({ settings: current, recordCount: count, lastBackupAt: last ?? null, version: appVersion, today: now() });
    for (const [key, text] of Object.entries(sums)) {
      const n = root.querySelector(`[data-summary="${key}"]`);
      if (n) n.textContent = text;
    }

    // 展开状态在读完数据后一次性设定（不先收起再展开）：每次进入设置页，卡片的默认展开规则
    // 重新生效（05 §7）。reset() 只清除首次标记，不直接改 open，避免出现收起的中间态。
    if (!initialized) {
      initialized = true;
      for (const d of root.querySelectorAll('details[data-card]')) {
        d.open = d.dataset.card === 'patient' ? patientOpenByDefault(current) : false;
      }
    }
    if (opts.focus && card(opts.focus)) card(opts.focus).open = true;
  }

  /** 重新进入设置页：恢复默认展开规则（下次 render 时一次性设定，见 render） */
  function reset() {
    initialized = false;
  }

  /* ---- 患者信息（FR-SET-01）：只保存有效字段；不做与阈值的联动写入 ---- */
  function patientFields(s) {
    const p = s.patient;
    const form = el('form', 'settings-form');
    form.id = 'patient-form';
    const input = (name, label, value, type = 'text') => {
      const lab = el('label', 'field');
      lab.append(el('span', 'field-label', label));
      const i = el('input', 'field-input');
      i.name = name;
      i.type = type;
      i.value = value ?? '';
      lab.append(i);
      return lab;
    };
    form.append(
      input('name', '姓名（可选）', p.name),
      input('birthYear', '出生年份', p.birthYear ?? '', 'text'),
      input('surgeryDate', 'TAVR 手术日期', p.surgeryDate ?? '', 'date'),
      input('valveType', '瓣膜类型（可选）', p.valveType),
    );
    const pace = el('label', 'radio');
    const paceBox = el('input');
    paceBox.type = 'checkbox';
    paceBox.name = 'pacemaker';
    paceBox.checked = p.pacemaker === true;
    pace.append(paceBox, document.createTextNode(' 装有起搏器'));
    form.append(pace, input('pacemakerLowerRate', '起搏下限频率（次/分，可选）', p.pacemakerLowerRate ?? '', 'text'));

    const hint = el('p', 'muted', '');
    hint.id = 'pacemaker-hint';
    if (p.pacemaker && p.pacemakerLowerRate) {
      hint.textContent = `建议将心率偏低阈值设为 ${p.pacemakerLowerRate - 5}。`;
      const apply = el('button', 'secondary', '一键应用');
      apply.type = 'button';
      apply.id = 'apply-pacemaker';
      hint.append(' ', apply);
    }
    form.append(hint);

    const save = el('button', 'primary', '保存患者信息');
    save.type = 'submit';
    form.append(save);
    const err = el('p', 'error');
    err.hidden = true;
    err.id = 'patient-error';
    form.append(err);

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      const birth = String(fd.get('birthYear') ?? '').trim();
      const lower = String(fd.get('pacemakerLowerRate') ?? '').trim();
      const next = {
        ...current,
        patient: {
          ...current.patient,
          name: String(fd.get('name') ?? '').trim().slice(0, 20),
          birthYear: birth === '' ? null : Number(birth),
          surgeryDate: fd.get('surgeryDate') || null,
          valveType: String(fd.get('valveType') ?? '').trim().slice(0, 40),
          pacemaker: fd.get('pacemaker') === 'on',
          pacemakerLowerRate: lower === '' ? null : Number(lower),
        },
      };
      const problem = patientProblem(next.patient);
      if (problem) {
        err.textContent = problem;
        err.hidden = false;
        return;
      }
      await commit(next, ['patient']);
    });

    // 一键应用：只修改数值，不改来源（FR-ALERT-05）
    const applyBtn = hint.querySelector('#apply-pacemaker');
    if (applyBtn) {
      applyBtn.addEventListener('click', async () => {
        const next = applyPacemakerSuggestion(current);
        const r = validateThresholds(thresholdsOnly(next));
        if (!r.ok) {
          showThresholdErrors(r.errors);
          return;
        }
        await commit(next, ['patient', 'thresholds']);
      });
    }
    return [form];
  }

  /* ---- 阈值（FR-SET-03、FR-ALERT-05）---- */
  function thresholdFields(s) {
    const form = el('form', 'settings-form');
    form.id = 'threshold-form';
    const note = el('p', 'notice', '以下为通用参考值，未经医生确认。拿到医嘱后，请把对应项的来源由"通用"改为"医嘱"。');
    form.append(note);
    for (const [groupName, keys] of THRESHOLD_GROUPS) {
      const group = el('fieldset', 'threshold-group');
      const legend = el('legend', null, groupName);
      legend.append(el('span', 'threshold-group-hint', '数值 · 来源（通用/医嘱）'));
      group.append(legend);
      for (const key of keys) group.append(thresholdRow(s, key));
      form.append(group);
    }
    const save = el('button', 'primary', '保存阈值');
    save.type = 'submit';
    const restore = el('button', 'secondary', '恢复全部默认');
    restore.type = 'button';
    restore.id = 'restore-defaults';
    const status = el('p', 'error');
    status.id = 'threshold-status';
    status.hidden = true;
    form.append(save, restore, status);

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      clearThresholdErrors(form);
      const values = {};
      const thresholds = {};
      for (const key of Object.keys(THRESHOLD_LABELS)) {
        const raw = String(form.elements[key].value).trim().replace(/[０-９．]/g, (c) =>
          c === '．' ? '.' : String.fromCharCode(c.charCodeAt(0) - 0xfee0));
        const n = raw === '' ? NaN : Number(raw);
        values[key] = n;
        thresholds[key] = {
          value: n,
          source: form.elements[`source:${key}`].value === 'doctor' ? 'doctor' : 'default',
        };
      }
      const r = validateThresholds(values);
      if (!r.ok) {
        showThresholdErrors(r.errors, form);
        return;
      }
      await commit({ ...current, thresholds }, ['thresholds']);
    });

    restore.addEventListener('click', async () => {
      await commit(restoreDefaults(current), ['thresholds']);
    });
    return [form];
  }

  /** 一行：名称 [数值] 单位 [来源▾]（窄屏或特大字号时名称单独一行） */
  function thresholdRow(s, key) {
    const [label, unit] = THRESHOLD_LABELS[key];
    const row = el('div', 'threshold-row');
    const lab = el('label', 'threshold-value');
    lab.append(el('span', 'threshold-name', label));
    const fieldBox = el('span', 'threshold-field');
    const i = el('input', 'field-input threshold-input');
    i.name = key;
    i.type = 'text';
    i.inputMode = 'decimal';
    i.value = String(s.thresholds[key].value);
    i.setAttribute('aria-label', `${label}（${unit}）`);
    fieldBox.append(i, el('span', 'threshold-unit', unit));
    lab.append(fieldBox);
    row.append(lab);

    const src = el('label', 'threshold-source');
    const sel = el('select');
    sel.name = `source:${key}`;
    sel.setAttribute('aria-label', `${label}来源`);
    for (const [v, t] of [['default', '通用'], ['doctor', '医嘱']]) {
      const o = el('option', null, t);
      o.value = v;
      if (s.thresholds[key].source === v) o.selected = true;
      sel.append(o);
    }
    src.append(sel);
    row.append(src);

    const err = el('p', 'error');
    err.hidden = true;
    err.dataset.errorFor = key;
    row.append(err);
    return row;
  }

  function showThresholdErrors(errors, form = root.querySelector('#threshold-form')) {
    const status = form.querySelector('#threshold-status');
    for (const [key, msg] of Object.entries(errors)) {
      const node = form.querySelector(`[data-error-for="${key}"]`);
      if (node) {
        node.textContent = msg;
        node.hidden = false;
      }
    }
    status.textContent = '阈值未保存：请按提示修改（设置不会部分保存）。';
    status.hidden = false;
  }

  function clearThresholdErrors(form) {
    form.querySelectorAll('[data-error-for]').forEach((n) => {
      n.hidden = true;
      n.textContent = '';
    });
    const status = form.querySelector('#threshold-status');
    status.hidden = true;
    status.textContent = '';
  }

  /* ---- 显示（FR-SET-04）：字号标准 / 大 / 特大，默认大；即时生效并保存 ----
     只保存字号本身，不重绘其它卡片：重绘会用已保存的数据覆盖患者信息、用药、阈值中
     尚未保存的输入（T-E2E-36）。 */
  function bindFontScale(s) {
    const radios = root.querySelectorAll('input[name="fontScale"]');
    radios.forEach((r) => {
      r.checked = r.value === s.ui.fontScale;
      r.onchange = async () => {
        if (!r.checked) return;
        applyFontScale(r.value);
        const saved = await repo.save({ ...current, ui: { ...current.ui, fontScale: r.value } });
        current = saved;
        onChange(saved);
        const sum = root.querySelector('[data-summary="font"]');
        if (sum) sum.textContent = FONT_LABEL[r.value];
      };
    });
  }

  /* ---- 用药（FR-SET-02）：药名 + 剂量用法，可增删 ---- */
  function medFields(s) {
    const wrap = el('div');
    const list = el('ul', 'med-list');
    const render = () => {
      list.replaceChildren(
        ...s.medications.map((m, idx) => {
          const li = el('li', 'med-row');
          li.append(el('span', null, `${m.name}　${m.dosage}`));
          const del = el('button', 'secondary small', '删除');
          del.type = 'button';
          del.addEventListener('click', async () => {
            const next = { ...current, medications: current.medications.filter((_, i) => i !== idx) };
            await commit(next, ['meds']);
          });
          li.append(del);
          return li;
        }),
      );
    };
    render();
    const form = el('form', 'settings-form');
    form.id = 'med-form';
    const name = el('input', 'field-input');
    name.name = 'name';
    name.placeholder = '药名';
    const dosage = el('input', 'field-input');
    dosage.name = 'dosage';
    dosage.placeholder = '剂量与用法（如 100mg 每日 1 次）';
    const add = el('button', 'primary', '+ 添加药物');
    add.type = 'submit';
    form.append(name, dosage, add);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const n = name.value.trim().slice(0, 30);
      if (!n) return;
      const next = {
        ...current,
        medications: [...current.medications, { id: crypto.randomUUID(), name: n, dosage: dosage.value.trim().slice(0, 60) }],
      };
      await commit(next, ['meds']);
    });
    wrap.append(list, form);
    return [wrap];
  }

  /* ---- 关于（05 §7、NFR-12）---- */
  function aboutFields(version) {
    return [
      el('p', null, `版本 ${version}`),
      el('p', null, '本应用只保存在这台手机里，不会上传到任何服务器。'),
      el('p', null, '本应用是记录辅助工具，不是医疗器械，提示仅供参考，不能代替医生的判断。身体不适请及时就医。'),
      el('p', 'muted', '本应用供患者本人及同住家属个人使用，不向其他患者推广。'),
    ];
  }

  function patientProblem(p) {
    if (p.birthYear != null && (!Number.isInteger(p.birthYear) || p.birthYear < 1900 || p.birthYear > 2100)) {
      return '出生年份请填写 4 位数字。';
    }
    if (p.pacemakerLowerRate != null && (!Number.isInteger(p.pacemakerLowerRate) || p.pacemakerLowerRate < 30 || p.pacemakerLowerRate > 120)) {
      return '起搏下限请填写 30–120 之间的整数。';
    }
    return null;
  }

  /**
   * 保存并刷新。只重建 sections 指定的卡片内容（data-section），其它卡片的表单保持不变，
   * 因此它们中未保存的输入不会被清空（T-E2E-36、T-E2E-37）。
   * 摘要与当前设置总是刷新（它们不含用户输入）。
   * @param {object} next
   * @param {string[]} sections 需要重建的 data-section 名称
   */
  async function commit(next, sections = []) {
    const saved = await repo.save(next);
    current = saved;
    onChange(saved);
    const builders = {
      patient: () => patientFields(current),
      thresholds: () => thresholdFields(current),
      meds: () => medFields(current),
    };
    for (const key of sections) {
      root.querySelector(`[data-section="${key}"]`).replaceChildren(...builders[key]());
    }
    await refreshSummaries();
  }

  /** 只刷新摘要文字（不重建任何表单） */
  async function refreshSummaries() {
    const count = await recordCount();
    const last = await lastBackupAt();
    const sums = settingsSummaries({ settings: current, recordCount: count, lastBackupAt: last ?? null, version: appVersion, today: now() });
    for (const [key, text] of Object.entries(sums)) {
      const n = root.querySelector(`[data-summary="${key}"]`);
      if (n) n.textContent = text;
    }
  }

  return { render, reset };
}
