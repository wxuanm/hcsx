// 迭代 5 端到端（07 §2.11）：导入（覆盖/合并）、密码错误不改数据、清除全部数据、恢复演练。
// 测试数据全部虚构。文件通过 Playwright 的 setInputFiles 在本地提供，不经网络。
import { test, expect } from '@playwright/test';
import { openCard } from './_settings.mjs';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PASSWORD = 'test-pass-123';

const field = (page, name) => page.getByLabel(name, { exact: true });
const save = (page) => page.getByRole('button', { name: '保存', exact: true });
const resultCard = (page) => page.getByRole('status', { name: '保存结果' });

async function addRecord(page, sys) {
  await field(page, '高压（收缩压，mmHg）').fill(sys);
  await save(page).click();
  // 10 分钟内连续录入会出现"确定再记一条吗？"（FR-ENTRY-10）。保存后要等待二者之一出现：
  // 重复面板在异步读取记录后才显示，不能只做一次瞬时判断。
  const repeat = page.getByRole('region', { name: '重复记录' });
  const card = resultCard(page);
  await expect(repeat.or(card)).toBeVisible();
  if (await repeat.isVisible()) {
    await repeat.getByRole('button', { name: '确定再记' }).click();
  }
  await card.getByRole('button', { name: '知道了' }).click();
}

async function exportBackupTo(page, password, dir) {
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'backup');
  await page.locator('#backup-form input[name="pw"]').fill(password);
  await page.locator('#backup-form input[name="pw2"]').fill(password);
  const download = page.waitForEvent('download');
  await page.locator('#backup-form').getByRole('button', { name: '导出加密备份' }).click();
  const file = await download;
  const path = join(dir, file.suggestedFilename());
  await file.saveAs(path);
  return path;
}

async function recordValues(page) {
  await page.getByRole('link', { name: '记录', exact: true }).click();
  return page.locator('#records .record-value').allTextContents();
}

test('T-E2E-06 导出 → 清除全部数据 → 导入（覆盖）→ 记录恢复', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tavr-e2e-'));
  await page.goto('/tavr/');
  await addRecord(page, '118');
  await addRecord(page, '131');
  const before = await recordValues(page);
  expect(before.length).toBe(2);

  const backupPath = await exportBackupTo(page, PASSWORD, dir);

  // 清除全部数据（FR-SET-06）：输入"删除"确认
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'clear');
  await page.getByRole('button', { name: '清除全部数据', exact: true }).click();
  await page.getByLabel('输入"删除"两字以确认', { exact: true }).fill('删除');
  await page.getByRole('button', { name: '确认清除', exact: true }).click();
  await expect(page.locator('#clear-status')).toContainText('已清除');
  expect(await recordValues(page)).toEqual([]);

  // 导入（覆盖）
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'import');
  await page.locator('#import-file').setInputFiles(backupPath);
  await page.locator('#import-password').fill(PASSWORD);
  await page.getByRole('button', { name: '读取备份', exact: true }).click();
  await expect(page.locator('#import-preview')).toContainText('共 2 条记录');
  await page.getByRole('radio', { name: '覆盖（清空现有数据后导入）', exact: false }).check();
  await page.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(page.locator('#import-status')).toContainText('导入完成');

  expect(await recordValues(page)).toEqual(before);
});

test('T-E2E-07 导入时输错密码 → 提示错误，现有数据不变', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tavr-e2e-'));
  await page.goto('/tavr/');
  await addRecord(page, '125');
  const backupPath = await exportBackupTo(page, PASSWORD, dir);

  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'import');
  await page.locator('#import-file').setInputFiles(backupPath);
  await page.locator('#import-password').fill('wrong-pass-999');
  await page.getByRole('button', { name: '读取备份', exact: true }).click();
  await expect(page.locator('#import-error')).toContainText('密码错误或文件已损坏');
  await expect(page.locator('#import-preview')).toBeHidden();

  expect((await recordValues(page)).length).toBe(1);
});

test('T-E2E-06m 合并导入：本机独有的记录保留，备份中的记录新增', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tavr-e2e-'));
  await page.goto('/tavr/');
  await addRecord(page, '120');
  const backupPath = await exportBackupTo(page, PASSWORD, dir);
  // 备份后本机再加一条（它不在备份中）。导出后页面停留在设置页，需先回到录入页
  await page.getByRole('link', { name: '录入', exact: true }).click();
  await addRecord(page, '140');

  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'import');
  await page.locator('#import-file').setInputFiles(backupPath);
  await page.locator('#import-password').fill(PASSWORD);
  await page.getByRole('button', { name: '读取备份', exact: true }).click();
  await page.getByRole('radio', { name: '合并（按记录编号去重）', exact: false }).check();
  await page.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(page.locator('#import-status')).toContainText('导入完成');

  // 备份的 1 条与本机的 1 条都在（同一条记录按 ID 去重，结果共 2 条）
  expect((await recordValues(page)).length).toBe(2);
});

test('T-E2E-FR-SET-06 清除全部数据：未输入"删除"则不清除', async ({ page }) => {
  await page.goto('/tavr/');
  await addRecord(page, '119');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'clear');
  await page.getByRole('button', { name: '清除全部数据', exact: true }).click();
  await page.getByLabel('输入"删除"两字以确认', { exact: true }).fill('删');
  await page.getByRole('button', { name: '确认清除', exact: true }).click();
  await expect(page.locator('#clear-error')).toContainText('请输入"删除"两字');
  expect((await recordValues(page)).length).toBe(1);
});

test('T-E2E-FR-BACKUP-03 导入前显示记录数与日期范围，覆盖/合并二选一必选', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tavr-e2e-'));
  await page.goto('/tavr/');
  await addRecord(page, '121');
  const backupPath = await exportBackupTo(page, PASSWORD, dir);

  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'import');
  await page.locator('#import-file').setInputFiles(backupPath);
  await page.locator('#import-password').fill(PASSWORD);
  await page.getByRole('button', { name: '读取备份', exact: true }).click();
  await expect(page.locator('#import-preview')).toContainText('共 1 条记录');
  await expect(page.locator('#import-preview')).toContainText('最早');
  await page.getByRole('button', { name: '确认导入', exact: true }).click();
  await expect(page.locator('#import-error')).toContainText('请选择导入方式');
});

test('T-E2E-FR-BACKUP-02 非备份文件 → 提示"不是有效的备份文件"，不改数据', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tavr-e2e-'));
  const bogus = join(dir, 'not-a-backup.tavrbak');
  writeFileSync(bogus, JSON.stringify({ hello: 'world' }));
  await page.goto('/tavr/');
  await addRecord(page, '122');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'import');
  await page.locator('#import-file').setInputFiles(bogus);
  await page.locator('#import-password').fill(PASSWORD);
  await page.getByRole('button', { name: '读取备份', exact: true }).click();
  await expect(page.locator('#import-error')).toContainText('不是有效的备份文件');
  expect((await recordValues(page)).length).toBe(1);
});
