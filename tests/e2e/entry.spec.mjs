// 迭代 2 录入流程端到端（07 §2.11）。测试数据全部虚构。
import { test, expect } from '@playwright/test';

const field = (page, name) => page.getByLabel(name, { exact: true });
const symptom = (page, name) => page.getByRole('checkbox', { name, exact: true });
/** "其他不舒服"折叠区（05 §3 症状分组） */
const moreSummary = (page) => page.locator('#symptoms-more > summary');
const openMore = async (page) => {
  if (!(await page.locator('#symptoms-more').evaluate((d) => d.open))) await moreSummary(page).click();
};
const save = (page) => page.getByRole('button', { name: '保存', exact: true });
const resultCard = (page) => page.getByRole('status', { name: '保存结果' });
const urgent = (page) => page.getByRole('alertdialog', { name: '紧急提示' });

test('T-E2E-01 录入四项未超出提示范围的值 → 保存 → 结果卡 → 知道了 → 表单清空、记录页出现该条', async ({ page }) => {
  await page.goto('/tavr/');
  await field(page, '高压（收缩压，mmHg）').fill('１２６');
  await field(page, '低压（舒张压，mmHg）').fill('78');
  await field(page, '心率（次/分）').fill('72');
  await field(page, '体重（kg）').fill('61.4');
  await field(page, '体温（℃）').fill('36.6');
  await save(page).click();

  await expect(resultCard(page)).toContainText('各项未超出提示范围');
  await resultCard(page).getByRole('button', { name: '知道了' }).click();
  await expect(resultCard(page)).toBeHidden();
  await expect(field(page, '高压（收缩压，mmHg）')).toHaveValue('');

  await page.getByRole('link', { name: '记录' }).click();
  await expect(page.locator('#records .record').first()).toContainText('血压 126/78');
  await expect(page.locator('#records .record').first()).toContainText('心率 72');
});

test('T-E2E-02 心率 38 → 全屏紧急提示含 tel:120 → 点"我知道了"关闭后显示结果卡', async ({ page }) => {
  await page.goto('/tavr/');
  await field(page, '心率（次/分）').fill('38');
  await save(page).click();

  await expect(urgent(page)).toBeVisible();
  await expect(urgent(page).getByRole('link', { name: '拨打 120' })).toHaveAttribute('href', 'tel:120');
  await expect(urgent(page)).toContainText('心率 38 次/分，低于 40');
  await urgent(page).getByRole('button', { name: '我知道了' }).click();
  await expect(urgent(page)).toBeHidden();
  await expect(resultCard(page)).toContainText('心率 38 次/分');
});

test('T-E2E-03 收缩压 300 → 提示"请检查数值"与确认面板；去修改 → 未保存；确认无误 → 保存并触发 AR-BP-01', async ({ page }) => {
  await page.goto('/tavr/');
  await field(page, '高压（收缩压，mmHg）').fill('300');
  await save(page).click();

  const panel = page.getByRole('region', { name: '请检查数值' });
  await expect(panel).toContainText('请检查数值');
  await panel.getByRole('button', { name: '去修改' }).click();
  await expect(panel).toBeHidden();
  await expect(page.locator('#records .record')).toHaveCount(0);

  await save(page).click();
  await page.getByRole('region', { name: '请检查数值' }).getByRole('button', { name: '确认无误，仍然保存' }).click();
  await expect(resultCard(page)).toContainText('明显偏高');
  await expect(page.getByRole('link', { name: '记录' })).toBeVisible();
});

test('T-E2E-13 录入页顶部 tel:120 按钮常驻可见，未保存时即可点击', async ({ page }) => {
  await page.goto('/tavr/');
  const sos = page.locator('.top-sos').getByRole('link', { name: '拨打 120' });
  await expect(sos).toBeVisible();
  await expect(sos).toHaveAttribute('href', 'tel:120');
});

test('T-E2E-14 选中胸痛/胸闷 → 症状区下方立即出现红色 [拨打 120]（未保存）；取消选中后消失', async ({ page }) => {
  await page.goto('/tavr/');
  const inline = page.locator('#emergency-inline');
  await expect(inline).toBeHidden();
  await symptom(page, '胸痛/胸闷').check();
  await expect(inline.getByRole('link', { name: '拨打 120' })).toBeVisible();
  await symptom(page, '胸痛/胸闷').uncheck();
  await expect(inline).toBeHidden();
});

test('T-E2E-15 选中"今日无以上不适" → 其他症状被禁用；再选任一其他症状 → "今日无以上不适"自动取消', async ({ page }) => {
  await page.goto('/tavr/');
  await openMore(page);
  await symptom(page, '今日无以上不适').check();
  await expect(symptom(page, '头晕/眼前发黑')).toBeDisabled();
  await symptom(page, '今日无以上不适').uncheck();
  await expect(symptom(page, '头晕/眼前发黑')).toBeEnabled();
  // 其他症状可选后，再选"今日无以上不适"：其他症状被清空并重新禁用（05 §3）
  await symptom(page, '头晕/眼前发黑').check();
  await symptom(page, '今日无以上不适').check();
  await expect(symptom(page, '头晕/眼前发黑')).not.toBeChecked();
  await expect(symptom(page, '头晕/眼前发黑')).toBeDisabled();
});

test('T-E2E-16 只勾选头晕、不填指标 → 保存成功；未勾选且未填指标 → 保存被阻止并提示', async ({ page }) => {
  await page.goto('/tavr/');
  await save(page).click();
  await expect(page.locator('#form-error')).toContainText('请至少填写一项指标');
  await expect(page.locator('#records .record')).toHaveCount(0);

  await openMore(page);
  await symptom(page, '头晕/眼前发黑').check();
  await save(page).click();
  await expect(resultCard(page)).toContainText('头晕或眼前发黑');
});

test('T-E2E-17 无预警保存后结果卡停留 10 秒仍在；点"知道了"后清空，记录人保持不变', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByLabel('家属', { exact: true }).check();
  await field(page, '高压（收缩压，mmHg）').fill('120');
  await save(page).click();
  await expect(resultCard(page)).toBeVisible();
  await page.waitForTimeout(10_000);
  await expect(resultCard(page)).toBeVisible();
  await resultCard(page).getByRole('button', { name: '知道了' }).click();
  await expect(field(page, '高压（收缩压，mmHg）')).toHaveValue('');
  await expect(page.getByLabel('家属', { exact: true })).toBeChecked();
});

test('T-E2E-19 选中肢体无力/口歪/说话不清 → 出现"何时开始？"；不填直接保存成功', async ({ page }) => {
  await page.goto('/tavr/');
  const onset = page.getByLabel('何时开始？', { exact: false });
  await expect(onset).toBeHidden();
  await symptom(page, '肢体无力/口歪/说话不清').check();
  await expect(onset).toBeVisible();
  await save(page).click();
  await expect(urgent(page)).toBeVisible();
  await urgent(page).getByRole('button', { name: '我知道了' }).click();
  await expect(resultCard(page)).toContainText('疑似卒中表现');
});

test('T-E2E-20 特大字号（24px）+ 360px 宽：录入页无横向滚动；保存按钮与 [拨打 120] 均可见', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/tavr/');
  await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
  await symptom(page, '胸痛/胸闷').check();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(save(page)).toBeVisible();
  await expect(page.locator('#emergency-inline').getByRole('link', { name: '拨打 120' })).toBeVisible();
});

const periodSelect = (page) => page.getByRole('combobox', { name: '时段', exact: true });
const curPeriod = () => {
  const h = new Date().getHours();
  return h >= 4 && h < 12 ? ['morning', '早上'] : h >= 12 && h < 18 ? ['noon', '中午'] : ['evening', '晚上'];
};

test('T-E2E-21b 时段可手动修改：选"晚上"后保存，记录时段为晚（FR-ENTRY-03）', async ({ page }) => {
  await page.goto('/tavr/');
  await periodSelect(page).selectOption('evening');
  await field(page, '高压（收缩压，mmHg）').fill('120');
  await save(page).click();
  await expect(resultCard(page)).toBeVisible();
  await resultCard(page).getByRole('button', { name: '知道了' }).click();
  await page.getByRole('link', { name: '记录' }).click();
  await expect(page.locator('#records .record').first()).toContainText('（晚）');
});

test('T-E2E-24 时段选择框（无可见标签）：选项含时段与今天的记录情况；保存后当前时段变为"今天已记 1 次"；无"今天已记录"概览行', async ({ page }) => {
  await page.goto('/tavr/');
  const select = periodSelect(page);
  await expect(select).toBeVisible();
  await expect(page.locator('#page-entry')).not.toContainText('记为');
  const [value, name] = curPeriod();
  await expect(select).toHaveValue(value);
  await expect(select.locator('option')).toHaveText(['早上 · 今天还没记', '中午 · 今天还没记', '晚上 · 今天还没记']);
  await expect(page.locator('#page-entry')).not.toContainText('今天已记录');

  await field(page, '高压（收缩压，mmHg）').fill('120');
  await save(page).click();
  await resultCard(page).getByRole('button', { name: '知道了' }).click();
  await expect(select.locator(`option[value="${value}"]`)).toHaveText(`${name} · 今天已记 1 次`);
  await expect(select).toHaveValue(value);
});

test('T-E2E-25 录入页血压标签为高压/低压；症状名称通俗（眼前发黑、晕倒、心慌）', async ({ page }) => {
  await page.goto('/tavr/');
  await expect(field(page, '高压（收缩压，mmHg）')).toBeVisible();
  await expect(field(page, '低压（舒张压，mmHg）')).toBeVisible();
  await openMore(page);
  for (const name of ['头晕/眼前发黑', '晕倒', '心慌/心跳不齐']) {
    await expect(symptom(page, name)).toBeVisible();
  }
  const text = await page.locator('#page-entry').innerText();
  for (const word of ['黑矇', '晕厥', '心悸']) {
    expect(text.includes(word), `页面不应出现"${word}"`).toBe(false);
  }
});

test('T-E2E-26 测量时间预填当前时间，可改；时段选择框在测量时间块内；改为昨天时选项显示昨天的记录情况', async ({ page }) => {
  await page.goto('/tavr/');
  const input = field(page, '测量时间');
  const diffMin = async () => {
    // 等 app.js 初始化完成并预填（自动重试），避免在脚本执行前读到空值
    await expect(input).toHaveValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    const v = await input.inputValue();
    return Math.abs(new Date(v).getTime() - Date.now()) / 60_000;
  };
  expect(await diffMin()).toBeLessThanOrEqual(1);

  const block = page.getByRole('group', { name: '测量时间' });
  await expect(block.getByRole('combobox', { name: '时段', exact: true })).toBeVisible();

  const y = new Date(Date.now() - 86_400_000);
  const pad = (n) => String(n).padStart(2, '0');
  const yKey = `${y.getFullYear()}-${pad(y.getMonth() + 1)}-${pad(y.getDate())}`;
  const yLabel = `${y.getMonth() + 1}月${y.getDate()}日`;
  const select = periodSelect(page);
  await input.fill(`${yKey}T08:00`);
  await expect(select).toHaveValue('morning');
  await expect(select.locator('option[value="morning"]')).toHaveText(`早上 · ${yLabel}还没记`);
  await field(page, '高压（收缩压，mmHg）').fill('120');
  await save(page).click();
  await resultCard(page).getByRole('button', { name: '知道了' }).click();
  expect(await diffMin()).toBeLessThanOrEqual(1);
  await expect(select.locator('option[value="morning"]')).toHaveText(/^早上 · 今天/);

  await input.fill(`${yKey}T09:00`);
  await expect(select.locator('option[value="morning"]')).toHaveText(`早上 · ${yLabel}已记 1 次`);

  await page.getByRole('link', { name: '记录' }).click();
  await expect(page.locator('#records .record').first()).toContainText(`${yKey} 08:00（早）`);
});

test('T-E2E-26 测量时间块紧凑：高度 ≤ 200px；时间框、时段选择框、备注框等宽对齐；无"自动判定"说明行', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await page.goto('/tavr/');
  await expect(field(page, '测量时间')).toHaveValue(/T\d{2}:\d{2}$/);
  const block = page.locator('.time-block');
  const box = await block.boundingBox();
  expect(box.height).toBeLessThanOrEqual(200);
  const time = await field(page, '测量时间').boundingBox();
  const select = await periodSelect(page).boundingBox();
  const note = await page.locator('#entry-form textarea[name="note"]').boundingBox();
  for (const b of [select, note]) {
    expect(Math.abs(b.x - time.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.width - time.width)).toBeLessThanOrEqual(1);
  }
  expect(select.height).toBeGreaterThanOrEqual(48);
  await expect(block).not.toContainText('自动判定');
});

// T-E2E-28 测量数值排列（05 §3）：pre 为标签前缀（编辑页为"编辑："），scope 为所在表单
async function measureLayout(page, scope, pre = '') {
  const box = async (name) => scope.getByLabel(`${pre}${name}`, { exact: true }).boundingBox();
  const labelBox = async (name) => scope.locator('.field-label', { hasText: `${pre}${name}` }).boundingBox();
  const names = ['心率（次/分）', '体重（kg）', '体温（℃）'];
  return {
    sys: await box('高压（收缩压，mmHg）'),
    dia: await box('低压（舒张压，mmHg）'),
    inputs: await Promise.all(names.map(box)),
    labels: await Promise.all(names.map(labelBox)),
  };
}
const mid = (b) => b.y + b.height / 2;

function expectDesktop({ dia, inputs }) {
  for (const b of inputs) {
    expect(Math.abs(b.y - inputs[0].y)).toBeLessThanOrEqual(1);
    expect(b.y).toBeGreaterThan(dia.y + dia.height);
  }
  expect(inputs[1].x).toBeGreaterThan(inputs[0].x + inputs[0].width);
  expect(inputs[2].x).toBeGreaterThan(inputs[1].x + inputs[1].width);
}

function expectMobile({ dia, inputs, labels }) {
  for (let i = 0; i < 3; i += 1) {
    expect(Math.abs(mid(labels[i]) - mid(inputs[i]))).toBeLessThanOrEqual(4);
    expect(labels[i].x + labels[i].width).toBeLessThanOrEqual(inputs[i].x);
    expect(Math.abs(inputs[i].x - dia.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((inputs[i].x + inputs[i].width) - (dia.x + dia.width))).toBeLessThanOrEqual(1);
    expect(inputs[i].height).toBeGreaterThanOrEqual(64);
  }
  expect(inputs[1].y).toBeGreaterThan(inputs[0].y + inputs[0].height - 1);
  expect(inputs[2].y).toBeGreaterThan(inputs[1].y + inputs[1].height - 1);
}

test('T-E2E-28 桌面：心率、体重、体温同一行，位于血压之下', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/tavr/');
  expectDesktop(await measureLayout(page, page.locator('#entry-form')));
});

test('T-E2E-28 移动端：心率、体重、体温标签在左、输入框在右，同一行不分行，输入框对齐', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await page.goto('/tavr/');
  expectMobile(await measureLayout(page, page.locator('#entry-form')));
  await page.setViewportSize({ width: 360, height: 800 });
  expectMobile(await measureLayout(page, page.locator('#entry-form')));
});

test('T-E2E-28 编辑页排列与录入页相同（桌面三列、移动端标签在左）', async ({ page }) => {
  await page.goto('/tavr/');
  await field(page, '高压（收缩压，mmHg）').fill('120');
  await save(page).click();
  await resultCard(page).getByRole('button', { name: '知道了' }).click();
  await page.getByRole('link', { name: '记录' }).click();
  const row = page.locator('#records .record').first();
  await row.getByRole('button', { name: '展开' }).click();
  await row.getByRole('button', { name: '编辑' }).click();
  const form = page.locator('#edit-form');
  await expect(form).toBeVisible();
  await page.setViewportSize({ width: 412, height: 860 });
  expectMobile(await measureLayout(page, form, '编辑：'));
  await page.setViewportSize({ width: 1024, height: 800 });
  expectDesktop(await measureLayout(page, form, '编辑：'));
});

test('T-E2E-29 症状分组：紧急症状常显，其余收在"其他不舒服"中；收起时显示已选项数；保存后恢复收起', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await page.goto('/tavr/');
  for (const name of ['今日无以上不适', '晕倒', '胸痛/胸闷', '肢体无力/口歪/说话不清']) {
    await expect(symptom(page, name)).toBeVisible();
  }
  const hidden = ['气短/憋气', '下肢水肿', '头晕/眼前发黑', '心慌/心跳不齐', '穿刺口异常', '出血', '其他'];
  for (const name of hidden) await expect(symptom(page, name)).toBeHidden();
  await expect(moreSummary(page)).toHaveText('其他不舒服（点开选择）');

  const group = page.locator('#symptoms-group');
  expect((await group.boundingBox()).height).toBeLessThanOrEqual(240);
  const chip = await page.locator('#symptoms .chip').first().boundingBox();
  expect(Math.abs(chip.height - 48)).toBeLessThanOrEqual(1);

  await moreSummary(page).click();
  for (const name of hidden) await expect(symptom(page, name)).toBeVisible();
  await symptom(page, '头晕/眼前发黑').check();
  await symptom(page, '出血').check();
  await moreSummary(page).click();
  await expect(symptom(page, '出血')).toBeHidden();
  await expect(moreSummary(page)).toHaveText('其他不舒服（已选 2 项）');

  await save(page).click();
  await resultCard(page).getByRole('button', { name: '知道了' }).click();
  await expect(moreSummary(page)).toHaveText('其他不舒服（点开选择）');
  await expect(page.locator('#symptoms-more')).not.toHaveAttribute('open', '');
  await moreSummary(page).click();
  await expect(symptom(page, '出血')).not.toBeChecked();
});

test('T-E2E-30 录入说明：表单之上的折叠卡片，默认收起，展开显示全部说明', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await page.goto('/tavr/');
  const help = page.locator('#entry-help');
  const summary = help.locator('summary');
  await expect(summary).toHaveText('录入说明');
  await expect(help).not.toHaveAttribute('open', '');
  const body = help.locator('.entry-help-body');
  await expect(body).toBeHidden();
  expect((await help.boundingBox()).height).toBeLessThanOrEqual(64);
  const formBox = await page.locator('#entry-form').boundingBox();
  expect((await help.boundingBox()).y).toBeLessThan(formBox.y);

  await summary.click();
  await expect(body).toBeVisible();
  await expect(body.locator('ol > li')).toHaveCount(7);
  for (const text of ['测了哪项填哪项', '以医生的要求为准', '拨打 120', '高压要大于低压']) {
    await expect(body).toContainText(text);
  }
  const all = await body.innerText();
  for (const word of ['正常', '异常', '诊断']) {
    expect(all.includes(word), `说明不应出现"${word}"`).toBe(false);
  }
  await summary.click();
  await expect(body).toBeHidden();
});

// T-E2E-31 移动端排列（05 §3）：血压两列不退化、标签分两行；症状 chip 等宽两列
async function expectMobileBp(scope, pre = '') {
  const sys = await scope.getByLabel(`${pre}高压（收缩压，mmHg）`, { exact: true }).boundingBox();
  const dia = await scope.getByLabel(`${pre}低压（舒张压，mmHg）`, { exact: true }).boundingBox();
  expect(Math.abs(sys.y - dia.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(sys.width - dia.width)).toBeLessThanOrEqual(1);
  expect(dia.x).toBeGreaterThan(sys.x + sys.width);
  for (const term of ['（收缩压，mmHg）', '（舒张压，mmHg）']) {
    const sub = scope.locator('.field-label-sub', { hasText: term });
    await expect(sub).toHaveText(term);
    const lines = await sub.evaluate((e) => e.getClientRects().length);
    expect(lines, `${term} 不应断行`).toBe(1);
    const label = await sub.evaluate((e) => e.closest('.field-label').getBoundingClientRect().top);
    expect((await sub.boundingBox()).y, `${term} 应在第二行`).toBeGreaterThan(label + 10);
  }
  // 括号部分不超出所在列（高压的不伸进低压列）
  const sysSub = await scope.locator('.field-label-sub').first().boundingBox();
  expect(sysSub.x + sysSub.width).toBeLessThanOrEqual(sys.x + sys.width + 1);
}

/** 每个 chip 文字各行的字符数（按字符矩形的 top 分组；不含勾号） */
const chipLines = (scope) => scope.locator('.chip').evaluateAll((chips) => chips.map((chip) => {
  const tops = [];
  const walker = document.createTreeWalker(chip, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement.closest('.tick')) continue;
    for (let i = 0; i < n.length; i += 1) {
      const r = document.createRange();
      r.setStart(n, i); r.setEnd(n, i + 1);
      const rect = r.getClientRects()[0];
      if (rect) tops.push(Math.round(rect.top));
    }
  }
  const counts = {};
  for (const t of tops) counts[t] = (counts[t] || 0) + 1;
  return { text: chip.textContent.replace('✓', ''), lines: Object.values(counts), height: chip.getBoundingClientRect().height };
}));

function expectChipText(list) {
  for (const { text, lines, height } of list) {
    expect(lines.length, `${text} 最多两行`).toBeLessThanOrEqual(2);
    expect(Math.min(...lines), `${text} 不应单字成行`).toBeGreaterThanOrEqual(2);
    expect(height, `${text} 高度`).toBeLessThanOrEqual(52);
  }
}

test('T-E2E-31 移动端：血压两列、标签分两行；症状 chip 等宽两列', async ({ page }) => {
  for (const [width, height] of [[360, 800], [412, 860]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/tavr/');
    const form = page.locator('#entry-form');
    await expectMobileBp(form);

    const box = async (name) => page.locator('.chip', { has: symptom(page, name) }).boundingBox();
    const group = await page.locator('#symptoms').boundingBox();
    const rows = [
      [await box('今日无以上不适'), await box('晕倒')],
      [await box('胸痛/胸闷'), await box('肢体无力/口歪/说话不清')],
    ];
    for (const [left, right] of rows) {
      expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(left.height - right.height)).toBeLessThanOrEqual(1);
      expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(left.x - group.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(right.x + right.width - (group.x + group.width))).toBeLessThanOrEqual(1);
      expect(right.height).toBeLessThanOrEqual(52);
    }
    expect(rows[1][0].y).toBeGreaterThan(rows[0][0].y + rows[0][0].height);
    const [, chest] = rows[1];
    const half = chest.width;

    await openMore(page);
    for (const chip of await page.locator('#symptoms-more .chip').all()) {
      const b = await chip.boundingBox();
      const atLeft = Math.abs(b.x - group.x) <= 1;
      const atRight = Math.abs(b.x - chest.x) <= 1;
      expect(atLeft || atRight, `${await chip.innerText()} 应在两列之一`).toBe(true);
      expect(b.height).toBeLessThanOrEqual(52);
      expect(Math.abs(b.width - half)).toBeLessThanOrEqual(1);
    }
    expectChipText(await chipLines(page.locator('#symptoms-group')));
    // 断行提示不改变无障碍名称
    for (const name of ['今日无以上不适', '胸痛/胸闷', '肢体无力/口歪/说话不清', '头晕/眼前发黑']) {
      await expect(symptom(page, name)).toHaveCount(1);
    }
  }

  // 特大字号：单列，每项一行
  await page.evaluate(() => { document.documentElement.dataset.font = 'xlarge'; });
  await page.setViewportSize({ width: 360, height: 800 });
  const big = await chipLines(page.locator('#symptoms-group'));
  expectChipText(big);
  for (const { text, lines } of big) expect(lines.length, `${text} 特大字号应一行`).toBe(1);
  const groupBox = await page.locator('#symptoms').boundingBox();
  for (const chip of await page.locator('#symptoms-group .chip').all()) {
    expect(Math.abs((await chip.boundingBox()).width - groupBox.width)).toBeLessThanOrEqual(1);
  }
  await page.evaluate(() => { delete document.documentElement.dataset.font; });

  // 编辑页血压排列同样
  await field(page, '高压（收缩压，mmHg）').fill('120');
  await save(page).click();
  await resultCard(page).getByRole('button', { name: '知道了' }).click();
  await page.getByRole('link', { name: '记录' }).click();
  const row = page.locator('#records .record').first();
  await row.getByRole('button', { name: '展开' }).click();
  await row.getByRole('button', { name: '编辑' }).click();
  const edit = page.locator('#edit-form');
  await expect(edit).toBeVisible();
  await expectMobileBp(edit, '编辑：');

  // 桌面：症状 chip 仍按内容宽度排列
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.getByRole('link', { name: '录入' }).click();
  const a = await page.locator('.chip', { has: symptom(page, '晕倒') }).boundingBox();
  const b = await page.locator('.chip', { has: symptom(page, '今日无以上不适') }).boundingBox();
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
  expect(a.width).toBeLessThan(b.width);
});
