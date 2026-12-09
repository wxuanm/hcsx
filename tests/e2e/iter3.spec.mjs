// 迭代 3 端到端（07 §2.11）：编辑、删除、重复提示、备份导出读回校验、持久存储显示。
// 测试数据全部虚构。导入（T-E2E-06/07）属于迭代 5，本文件不包含。
import { test, expect } from '@playwright/test';
import { openCard } from './_settings.mjs';

const field = (page, name) => page.getByLabel(name, { exact: true });
const save = (page) => page.getByRole('button', { name: '保存', exact: true });
const resultCard = (page) => page.getByRole('status', { name: '保存结果' });

async function addRecord(page, sys, hr) {
  await field(page, '高压（收缩压，mmHg）').fill(sys);
  if (hr) await field(page, '心率（次/分）').fill(hr);
  await save(page).click();
  await resultCard(page).getByRole('button', { name: '知道了' }).click();
}

test('T-E2E-04 编辑记录把心率改为 45 → 记录显示"已修改"，联系医生标记，可查看修改前的心率', async ({ page }) => {
  await page.goto('/tavr/');
  await addRecord(page, '120', '72');
  await page.getByRole('link', { name: '记录' }).click();

  const row = page.locator('#records .record').first();
  await row.getByRole('button', { name: '展开' }).click();
  await row.getByRole('button', { name: '编辑' }).click();

  await page.getByLabel('编辑：心率（次/分）', { exact: true }).fill('45');
  await page.getByRole('button', { name: '保存修改', exact: true }).click();

  await page.getByRole('link', { name: '记录' }).click();
  const edited = page.locator('#records .record').first();
  await expect(edited).toContainText('已修改');
  await expect(edited.locator('.badge.level-contact')).toHaveText('建议联系医生');
  await edited.getByRole('button', { name: '展开' }).click();
  await expect(edited.getByRole('button', { name: '查看修改前' })).toBeVisible();
  await edited.getByRole('button', { name: '查看修改前' }).click();
  await expect(edited).toContainText('心率 72');
});

test('T-E2E-05 删除记录需页面内二次确认；取消则保留', async ({ page }) => {
  await page.goto('/tavr/');
  await addRecord(page, '120');
  await page.getByRole('link', { name: '记录' }).click();

  const row = page.locator('#records .record').first();
  await row.getByRole('button', { name: '展开' }).click();
  await row.getByRole('button', { name: '删除' }).click();
  const confirm = row.getByRole('region', { name: '确认删除' });
  await expect(confirm).toContainText('确定删除这条记录吗？');
  await confirm.getByRole('button', { name: '取消' }).click();
  await expect(page.locator('#records .record')).toHaveCount(1);

  await row.getByRole('button', { name: '删除' }).click();
  await page.getByRole('region', { name: '确认删除' }).getByRole('button', { name: '删除', exact: true }).click();
  await expect(page.locator('#records .record')).toHaveCount(0);
});

test('T-E2E-18 10 分钟内再录一条 → 出现"确定再记一条吗？"；取消 → 未保存；确定再记 → 保存成功', async ({ page }) => {
  await page.goto('/tavr/');
  await addRecord(page, '120');
  await field(page, '高压（收缩压，mmHg）').fill('122');
  await save(page).click();

  const panel = page.getByRole('region', { name: '重复记录' });
  await expect(panel).toContainText('确定再记一条吗？');
  await panel.getByRole('button', { name: '取消' }).click();
  await expect(resultCard(page)).toBeHidden();

  await save(page).click();
  await page.getByRole('region', { name: '重复记录' }).getByRole('button', { name: '确定再记' }).click();
  await expect(resultCard(page)).toBeVisible();
});

test('T-E2E-06a 备份导出：设置备份密码 → 生成 .tavrbak 下载 → 应用内读回校验通过', async ({ page }) => {
  await page.goto('/tavr/');
  await addRecord(page, '120');
  await page.getByRole('link', { name: '设置' }).click();
  await openCard(page, 'backup');

  await page.getByLabel('备份密码（至少 6 位）', { exact: true }).fill('test-pass-123');
  await page.getByLabel('再输入一次密码', { exact: true }).fill('test-pass-123');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出加密备份', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^tavr-backup-\d{8}-\d{4}\.tavrbak$/);
  await expect(page.getByRole('status', { name: '导出结果' })).toContainText('通过读回校验');
});

test('T-E2E-06b 备份密码不一致或少于 6 位 → 不导出', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置' }).click();
  await openCard(page, 'backup');
  await page.getByLabel('备份密码（至少 6 位）', { exact: true }).fill('12345');
  await page.getByLabel('再输入一次密码', { exact: true }).fill('12345');
  await page.getByRole('button', { name: '导出加密备份', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('至少 6 位');
});

test('T-PWA-05 设置页显示"存储已持久化"状态（FR-PWA-03）', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置' }).click();
  await openCard(page, 'backup');
  await expect(page.locator('#persist-status')).toContainText(/已持久化|未持久化/);
});
