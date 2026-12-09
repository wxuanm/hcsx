// 离线与隐私端到端（迭代 1 起的 T-E2E-08 / T-E2E-10 保持不变）。测试数据全部虚构。
import { test, expect } from '@playwright/test';

test('T-E2E-10 全程只请求同源资源，无任何外部请求', async ({ page }) => {
  const external = [];
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== 'http://localhost:8080') external.push(route.request().url());
    route.continue();
  });
  await page.goto('/tavr/');
  await page.getByLabel('高压（收缩压，mmHg）', { exact: true }).fill('128');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('status', { name: '保存结果' })).toBeVisible();
  expect(external).toEqual([]);
});

test('T-E2E-08 加载完成后离线，刷新仍可打开并录入', async ({ page, context }) => {
  await page.goto('/tavr/');
  // 首次安装：SW 预缓存完成后需再加载一次页面才会受其控制（sw.js 不调用 clients.claim）
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: '保存', exact: true })).toBeVisible();
  await page.getByLabel('高压（收缩压，mmHg）', { exact: true }).fill('118');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('status', { name: '保存结果' })).toBeVisible();
});
