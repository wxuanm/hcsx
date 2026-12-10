// 字号设定端到端（FR-SET-04、05 §1、§2、§10）：根字号按档位缩放，组件随之等比变化；底部导航固定；
// 打印固定 10.5pt；导入备份后字号立即生效。测试数据全部虚构。
import { test, expect } from '@playwright/test';
import { openCard } from './_settings.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PASSWORD = 'test-pass-123';
const ROOT = { normal: 18, large: 20, xlarge: 24 };
const RADIO = { normal: '标准', large: '大', xlarge: '特大' };

async function setFont(page, key) {
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'font');
  await page.getByRole('radio', { name: RADIO[key], exact: true }).check();
  await page.getByRole('link', { name: '录入', exact: true }).click();
}

/** 各类组件的计算字号（px）与根字号的比值 */
async function ratios(page) {
  return page.evaluate(() => {
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const pick = (sel) => {
      const el = document.querySelector(sel);
      return el ? parseFloat(getComputedStyle(el).fontSize) / root : null;
    };
    return {
      root,
      body: pick('body'),
      label: pick('.field-label'),
      input: pick('#entry-form input[name="sys"]'),
      chip: pick('.chip'),
      primary: pick('.primary'),
      measure: pick('.measure-grid input[name="sys"]'),
    };
  });
}

test('T-E2E-32 三档字号：根字号为 18/20/24px，各组件字号与根字号的比例不变（组件随档位等比缩放）', async ({ page }) => {
  await setFont(page, 'large');
  const base = await ratios(page);
  expect(base.root).toBe(20);
  for (const key of ['normal', 'xlarge']) {
    await setFont(page, key);
    const r = await ratios(page);
    expect(r.root, key).toBe(ROOT[key]);
    for (const k of ['body', 'label', 'input', 'chip', 'primary', 'measure']) {
      expect(r[k], `${key} ${k}`).toBeCloseTo(base[k], 3);
    }
  }
});

test('T-E2E-32b 底部导航字号固定 20px，不随字号档变化（05 §10）', async ({ page }) => {
  for (const key of ['normal', 'large', 'xlarge']) {
    await setFont(page, key);
    const size = await page.locator('.bottom-nav a').first().evaluate((a) => getComputedStyle(a).fontSize);
    expect(size, key).toBe('20px');
  }
});

test('T-E2E-33 测量数值输入框字号 ≥ 1.6rem（大档 32px），随档位缩放', async ({ page }) => {
  for (const key of ['normal', 'large', 'xlarge']) {
    await setFont(page, key);
    const sizes = await page.locator('.measure-grid input.field-input').evaluateAll((els) =>
      els.map((e) => parseFloat(getComputedStyle(e).fontSize)),
    );
    expect(sizes.length).toBeGreaterThanOrEqual(5);
    const root = ROOT[key];
    for (const s of sizes) expect(s, key).toBeGreaterThanOrEqual(1.6 * root - 0.01);
  }
});

test('T-E2E-34 打印时字号固定为 10.5pt（14px），与屏幕字号档无关（05 §6）', async ({ page }) => {
  await setFont(page, 'xlarge');
  await page.emulateMedia({ media: 'print' });
  const size = await page.locator('body').evaluate((b) => getComputedStyle(b).fontSize);
  expect(size).toBe('14px');
  await page.emulateMedia({ media: 'screen' });
});

test('T-E2E-35 导入备份后，备份中的字号档立即生效（不必刷新页面）', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tavr-font-'));
  await setFont(page, 'xlarge');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'backup');
  await page.locator('#backup-form input[name="pw"]').fill(PASSWORD);
  await page.locator('#backup-form input[name="pw2"]').fill(PASSWORD);
  const download = page.waitForEvent('download');
  await page.locator('#backup-form').getByRole('button', { name: '导出加密备份' }).click();
  const file = await download;
  const backupPath = join(dir, file.suggestedFilename());
  await file.saveAs(backupPath);

  // 清除全部数据会把字号恢复为默认"大"
  await openCard(page, 'clear');
  await page.getByRole('button', { name: '清除全部数据', exact: true }).click();
  await page.getByLabel('输入"删除"两字以确认', { exact: true }).fill('删除');
  await page.getByRole('button', { name: '确认清除', exact: true }).click();
  await expect(page.locator('#clear-status')).toContainText('已清除');
  expect(await page.locator('html').getAttribute('data-font')).toBeNull();

  await openCard(page, 'import');
  await page.locator('#import-file').setInputFiles(backupPath);
  await page.locator('#import-password').fill(PASSWORD);
  await page.getByRole('button', { name: '读取备份', exact: true }).click();
  await page.getByRole('radio', { name: '覆盖（清空现有数据后导入）', exact: false }).check();
  await page.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(page.locator('#import-status')).toContainText('导入完成');

  await expect(page.locator('html')).toHaveAttribute('data-font', 'xlarge');
  await openCard(page, 'font');
  await expect(page.getByRole('radio', { name: '特大', exact: true })).toBeChecked();
});

test('T-E2E-36 设置页未保存的患者信息、用药、阈值输入，切换字号后保留（不因重绘而清空）', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  for (const k of ['font', 'patient', 'meds', 'thresholds']) await openCard(page, k);
  await page.locator('#patient-form input[name="name"]').fill('测试患者甲');
  await page.locator('#patient-form input[name="valveType"]').fill('测试瓣膜');
  await page.locator('#med-form input').first().fill('测试药物');
  await page.locator('#threshold-form input[name="hr.low"]').fill('45');
  await page.getByRole('radio', { name: '特大', exact: true }).check();
  await expect(page.locator('html')).toHaveAttribute('data-font', 'xlarge');
  expect(await page.locator('#patient-form input[name="name"]').inputValue()).toBe('测试患者甲');
  expect(await page.locator('#patient-form input[name="valveType"]').inputValue()).toBe('测试瓣膜');
  expect(await page.locator('#med-form input').first().inputValue()).toBe('测试药物');
  expect(await page.locator('#threshold-form input[name="hr.low"]').inputValue()).toBe('45');
});

test('T-E2E-36b 切换字号后，字号卡摘要即时更新为新档位，且字号已写入存储', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'font');
  await page.getByRole('radio', { name: '特大', exact: true }).check();
  await expect(page.locator('[data-summary="font"]')).toHaveText('特大');
  await page.reload();
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-font', 'xlarge');
});

test('T-E2E-37 患者信息保存后，设置页其它卡片未保存的用药输入保留（不因保存而清空）', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  for (const k of ['patient', 'meds']) await openCard(page, k);
  await page.locator('#med-form input[name="name"]').fill('测试药物');
  await page.locator('#med-form input[name="dosage"]').fill('测试剂量');
  await page.locator('#patient-form input[name="name"]').fill('测试患者甲');
  await page.locator('#patient-form').getByRole('button', { name: '保存患者信息' }).click();
  // 保存完成的界面信号：患者卡被重建，其姓名框回显已保存的值（由存储重新生成，而非残留输入）
  await expect(page.locator('#patient-form input[name="name"]')).toHaveValue('测试患者甲');
  await expect(page.locator('#patient-error')).toBeHidden();
  expect(await page.locator('#med-form input[name="name"]').inputValue()).toBe('测试药物');
  expect(await page.locator('#med-form input[name="dosage"]').inputValue()).toBe('测试剂量');
});

test('T-E2E-37b 阈值保存后，设置页其它卡片未保存的患者信息输入保留', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  for (const k of ['patient', 'thresholds']) await openCard(page, k);
  await page.locator('#patient-form input[name="valveType"]').fill('测试瓣膜');
  await page.locator('#threshold-form input[name="hr.low"]').fill('46');
  await page.locator('#threshold-form').getByRole('button', { name: '保存阈值' }).click();
  await expect(page.locator('#threshold-status')).toBeHidden();
  expect(await page.locator('#patient-form input[name="valveType"]').inputValue()).toBe('测试瓣膜');
});

// ---- 编辑页离开前确认（05 §5、§1）----
const editSeed = async (page) => {
  await page.goto('/tavr/');
  await page.locator('#entry-form input[name="sys"]').fill('118');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('button', { name: '知道了' }).click();
  await page.getByRole('link', { name: '记录', exact: true }).click();
  await page.locator('#records .record').first().getByRole('button', { name: '展开', exact: true }).click();
  await page.locator('#records .record').first().getByRole('button', { name: '编辑', exact: true }).click();
  await expect(page.locator('#page-edit')).toBeVisible();
};
const leavePanel = (page) => page.getByRole('region', { name: '未保存的修改' });

test('T-E2E-38 编辑页有未保存修改时切到其它页面：弹出确认面板并留在编辑页', async ({ page }) => {
  await editSeed(page);
  await page.locator('#page-edit input[name="sys"]').fill('999');
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(leavePanel(page)).toBeVisible();
  await expect(page.locator('#page-edit')).toBeVisible();
  await expect(page.locator('#page-trend')).toBeHidden();
  expect(await page.locator('#page-edit input[name="sys"]').inputValue()).toBe('999');
});

test('T-E2E-38b 点 [继续编辑] 留在编辑页，修改保留，面板收起', async ({ page }) => {
  await editSeed(page);
  await page.locator('#page-edit input[name="sys"]').fill('999');
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await leavePanel(page).getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(leavePanel(page)).toBeHidden();
  await expect(page.locator('#page-edit')).toBeVisible();
  expect(await page.locator('#page-edit input[name="sys"]').inputValue()).toBe('999');
});

test('T-E2E-38c 点 [放弃修改] 离开到原目标页，未保存修改丢弃', async ({ page }) => {
  await editSeed(page);
  await page.locator('#page-edit input[name="sys"]').fill('999');
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await leavePanel(page).getByRole('button', { name: '放弃修改', exact: true }).click();
  await expect(page.locator('#page-trend')).toBeVisible();
  await expect(leavePanel(page)).toBeHidden();
  // 记录未被改动
  await page.getByRole('link', { name: '记录', exact: true }).click();
  await expect(page.locator('#records .record-value').first()).toContainText('118');
});

test('T-E2E-38d 编辑页无修改时直接离开，不弹面板', async ({ page }) => {
  await editSeed(page);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(page.locator('#page-trend')).toBeVisible();
  await expect(leavePanel(page)).toBeHidden();
});

test('T-E2E-38e 保存修改后离开，不弹面板', async ({ page }) => {
  await editSeed(page);
  await page.locator('#page-edit input[name="sys"]').fill('121');
  await page.locator('#page-edit').getByRole('button', { name: '保存修改', exact: true }).click();
  await expect(page.locator('#page-records')).toBeVisible();
  await expect(leavePanel(page)).toBeHidden();
});

test('T-E2E-38f 编辑页 [取消] 按钮在有未保存修改时同样先确认', async ({ page }) => {
  await editSeed(page);
  await page.locator('#page-edit input[name="sys"]').fill('999');
  await page.locator('#edit-cancel').click();
  await expect(leavePanel(page)).toBeVisible();
  await expect(page.locator('#page-edit')).toBeVisible();
});
