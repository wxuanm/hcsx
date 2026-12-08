// 移动端安装按钮（FR-PWA-04）：beforeinstallprompt 可能在 app.js 模块执行之前派发。
// 真实竞争窗口：<head> 的经典脚本（install-early.js）已执行 → app.js 模块尚未执行。
// 用路由延迟 app.js 来制造这个窗口；派发时经典脚本的监听器已在，模块的监听器还不在。
import { test, expect } from '@playwright/test';

// 在 app.js 模块加载前延迟，给事件派发留出窗口
const delayModule = (page, ms = 500) =>
  page.route('**/js/app.js', async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.continue();
  });

// 在竞争窗口内派发事件（经典脚本已执行，模块未执行）。先断言确实处于窗口内，否则测试无意义。
const dispatchInWindow = async (page) => {
  const inWindow = await page.evaluate(() => window.__appModuleStarted !== true);
  if (!inWindow) throw new Error('测试未处于竞争窗口：app.js 已执行，时序前提不成立');
  return page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => {
      window.__prompted = true;
      return Promise.resolve();
    };
    window.dispatchEvent(e);
  });
};

test('竞争窗口内派发的 beforeinstallprompt 不丢失：横幅显示"安装"按钮（移动端）', async ({ page }) => {
  await delayModule(page);
  await page.goto('/tavr/', { waitUntil: 'commit' });
  // 等经典脚本执行完（它注册了监听器），模块仍被延迟
  await page.waitForFunction(() => typeof window.__tavrInstall === 'object');
  await dispatchInWindow(page);
  await expect(page.locator('#banner').getByRole('button', { name: '安装' })).toBeVisible({ timeout: 10000 });
});

test('晚到的 beforeinstallprompt 同样显示"安装"按钮（对照）', async ({ page }) => {
  await page.goto('/tavr/');
  // 对照：等模块执行完毕后再派发（"晚到"，不在竞争窗口内），不做窗口断言
  await page.waitForFunction(() => window.__appModuleStarted === true && document.getElementById('banner'));
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => Promise.resolve();
    window.dispatchEvent(e);
  });
  await expect(page.locator('#banner').getByRole('button', { name: '安装' })).toBeVisible();
});

test('竞争窗口事件被接管后，"安装"点击调起 prompt，且不把它记为关闭', async ({ page }) => {
  await delayModule(page);
  await page.goto('/tavr/', { waitUntil: 'commit' });
  await page.waitForFunction(() => typeof window.__tavrInstall === 'object');
  await dispatchInWindow(page);
  await page.locator('#banner').getByRole('button', { name: '安装' }).click({ timeout: 10000 });
  expect(await page.evaluate(() => window.__prompted === true)).toBe(true);
  const dismissed = await page.evaluate(async () => {
    const open = indexedDB.open('tavr-monitor', 1);
    return new Promise((res) => {
      open.onsuccess = () => {
        const db = open.result;
        const g = db.transaction('meta').objectStore('meta').get('installPromptDismissedAt');
        g.onsuccess = () => { res(g.result ? g.result.value : null); db.close(); };
      };
    });
  });
  expect(dismissed).toBeNull();
});
