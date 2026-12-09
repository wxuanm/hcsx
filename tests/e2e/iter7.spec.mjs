// 迭代 7 端到端：首次使用引导卡（05 §9）、底部导航遮挡（05 §10）、性能（NFR-04）、横幅（FR-PWA-04）。
// 测试数据全部虚构。性能阈值以 NFR-04 为准；在开发机上测得的数字不代表患者手机，真机数字见 UAT。
import { test, expect } from '@playwright/test';

const field = (page, name) => page.getByLabel(name, { exact: true });

test('首次使用引导卡：首次打开显示"建议先到设置页填写手术日期和用药"，[以后再说] 后不再显示', async ({ page }) => {
  await page.goto('/tavr/');
  const card = page.locator('#onboard');
  await expect(card).toContainText('建议先到设置页填写手术日期和用药');
  await card.getByRole('button', { name: '以后再说' }).click();
  await expect(card).toBeHidden();
  await page.reload();
  await expect(page.locator('#onboard')).toBeHidden();
});

test('首次使用引导卡：[去填写] 跳到设置页，并同样记为已读', async ({ page }) => {
  await page.goto('/tavr/');
  await page.locator('#onboard').getByRole('button', { name: '去填写' }).click();
  await expect(page.locator('#page-settings')).toBeVisible();
  await page.goto('/tavr/');
  await expect(page.locator('#onboard')).toBeHidden();
});

test('未设置手术日期时，录入页不显示"术后第 N 天"', async ({ page }) => {
  await page.goto('/tavr/');
  await expect(page.locator('#post-op-day')).toBeHidden();
});

test('设置手术日期后，录入页显示"术后第 N 天"', async ({ page }) => {
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await page.locator('#patient-form input[name="surgeryDate"]').fill('2026-11-20');
  await page.locator('#patient-form').getByRole('button', { name: '保存患者信息' }).click();
  await page.getByRole('link', { name: '录入', exact: true }).click();
  await expect(page.locator('#post-op-day')).toContainText('术后第');
});

test('底部导航 5 项在 360px 宽、特大字号下完整可见，且保存按钮不被遮挡（05 §10）', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/tavr/');
  await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
  for (const name of ['录入', '趋势', '记录', '汇总', '设置']) {
    await expect(page.getByRole('link', { name, exact: true }).first()).toBeVisible();
  }
  // 保存按钮滚动到视口内后，其可点击中心点不应落在底部导航内（即未被遮挡）
  const save = page.getByRole('button', { name: '保存', exact: true });
  await save.scrollIntoViewIfNeeded();
  const covered = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '保存' && b.offsetParent);
    const nav = document.querySelector('.bottom-nav').getBoundingClientRect();
    const r = btn.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return { overlapsNav: cy > nav.top && cy < nav.bottom, hitIsSave: !!hit && (hit === btn || btn.contains(hit)) };
  });
  expect(covered.overlapsNav).toBe(false);
  expect(covered.hitIsSave).toBe(true);
});

test('紧急入口 [拨打 120] 不被底部导航遮挡（05 §10）', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/tavr/');
  await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
  await page.locator('input[name="symptoms"][value="chest_pain"]').check({ force: true });
  const sos = page.locator('#emergency-inline a');
  await expect(sos).toBeVisible();
  const hit = await page.evaluate(() => {
    const a = document.querySelector('#emergency-inline a');
    const nav = document.querySelector('.bottom-nav').getBoundingClientRect();
    const r = a.getBoundingClientRect();
    return { overlapsNav: r.bottom > nav.top && r.top < nav.bottom };
  });
  expect(hit.overlapsNav).toBe(false);
});

test('NFR-04 冷启动到可录入 ≤ 2 秒（已缓存时；开发机测量，真机以 UAT 为准）', async ({ page }) => {
  await page.goto('/tavr/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const t0 = Date.now();
  await page.goto('/tavr/');
  await expect(page.getByRole('button', { name: '保存', exact: true })).toBeVisible();
  const ms = Date.now() - t0;
  console.log(`PERF cold-start-to-entry: ${ms} ms`);
  expect(ms).toBeLessThanOrEqual(2000);
});

test('NFR-04 保存一条记录 ≤ 300ms（点击保存到结果卡出现，开发机测量）', async ({ page }) => {
  await page.goto('/tavr/');
  await field(page, '高压（收缩压，mmHg）').fill('124');
  const t0 = Date.now();
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('status', { name: '保存结果' })).toBeVisible();
  const ms = Date.now() - t0;
  console.log(`PERF save-to-result-card: ${ms} ms`);
  expect(ms).toBeLessThanOrEqual(300);
});

test('横幅：微信内打开（UA 含 MicroMessenger）显示"请用 Chrome/Edge 打开"，且无关闭按钮', async ({ browser }) => {
  const ctx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0 Mobile Safari/537.36 MicroMessenger/8.0.47',
  });
  const page = await ctx.newPage();
  await page.goto('http://localhost:8080/tavr/');
  const banner = page.locator('#banner');
  await expect(banner).toContainText('在浏览器打开');
  await expect(banner.getByRole('button', { name: '关闭' })).toHaveCount(0);
  await ctx.close();
});
