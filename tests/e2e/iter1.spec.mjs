// 迭代 1 端到端用例（07 §2.11）。测试数据全部虚构。
import { test, expect } from '@playwright/test';

test('T-E2E-10 全程只请求同源 /tavr/ 资源，无任何外部请求', async ({ page }) => {
  const external = [];
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== 'http://localhost:8080') external.push(route.request().url());
    route.continue();
  });
  await page.goto('/tavr/');
  await page.getByLabel('收缩压（mmHg）').fill('128');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('status')).toHaveText('已保存');
  expect(external).toEqual([]);
});

test('T-E2E-01（迭代 1 子集）录入收缩压 → 保存 → 列表显示', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByLabel('收缩压（mmHg）').fill('１２６');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('status')).toHaveText('已保存');
  await expect(page.getByLabel('收缩压（mmHg）')).toHaveValue('');
  await expect(page.locator('#records .record-value').first()).toHaveText('收缩压 126 mmHg');
});

test('T-E2E-03（迭代 1 子集）收缩压 300 → 提示"请检查数值"，不保存', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByLabel('收缩压（mmHg）').fill('300');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('#sys-error')).toContainText('请检查数值');
  await expect(page.locator('#records .record')).toHaveCount(0);
});

test('T-E2E-08 加载完成后离线，刷新仍可打开并录入', async ({ page, context }) => {
  await page.goto('/tavr/');
  // 首次安装：SW 预缓存完成后需再加载一次页面才会受其控制（sw.js 不调用 clients.claim）
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'TAVR 术后监测' })).toBeVisible();
  await page.getByLabel('收缩压（mmHg）').fill('118');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('status')).toHaveText('已保存');
});
