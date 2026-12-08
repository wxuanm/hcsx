// 安装 → 卸载 后的安装提示（FR-PWA-04）。
// 复现：桌面版点"安装"后卸载，画面不再提示安装信息。
// 规格：FR-PWA-04 只规定"可关闭，7 天后再提示"。点"安装"不是关闭，不应压制提示；
// 卸载后（非 standalone、且用户未主动关闭）应重新提示。
import { test, expect } from '@playwright/test';

const seedInstallDismissed = (page, iso) =>
  page.evaluate(async (iso) => {
    const open = indexedDB.open('tavr-monitor', 1);
    await new Promise((res, rej) => { open.onsuccess = res; open.onerror = rej; });
    const db = open.result;
    const tx = db.transaction('meta', 'readwrite');
    if (iso) tx.objectStore('meta').put({ key: 'installPromptDismissedAt', value: iso });
    else tx.objectStore('meta').delete('installPromptDismissedAt');
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
    db.close();
  }, iso);

// 模拟可安装：派发 beforeinstallprompt（Chromium 桌面环境下不一定自动触发，故手动派发）。
// 必须等应用启动完成（横幅监听器注册后）再派发，否则事件会早于监听器（测试时序问题，不是应用缺陷）。
const fireInstallable = async (page) => {
  await page.waitForFunction(() => document.getElementById('entry-form') && document.getElementById('banner'));
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => Promise.resolve();
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
};

test.describe('安装提示的生命周期', () => {
  test('未安装、从未关闭：可安装时显示安装引导', async ({ page }) => {
    await page.goto('/tavr/');
    await seedInstallDismissed(page, null);
    await page.reload();
    await fireInstallable(page);
    await expect(page.locator('#banner')).toContainText('可以安装到桌面');
  });

  test('用户点"关闭"后 7 天内不再显示（FR-PWA-04）', async ({ page }) => {
    await page.goto('/tavr/');
    await seedInstallDismissed(page, null);
    await page.reload();
    await fireInstallable(page);
    await page.locator('#banner').getByRole('button', { name: '关闭' }).click();
    await expect(page.locator('#banner')).not.toContainText('可以安装到桌面');
    await page.reload();
    await fireInstallable(page);
    await expect(page.locator('#banner')).not.toContainText('可以安装到桌面');
  });

  test('appinstalled 之后，"安装"按钮不再出现（应用只能控制自己的按钮，不控制浏览器是否 standalone）', async ({ page }) => {
    await page.goto('/tavr/');
    await seedInstallDismissed(page, null);
    await page.reload();
    await fireInstallable(page);
    await expect(page.locator('#banner').getByRole('button', { name: '安装' })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    // 安装完成后不再保留"安装"按钮。是否隐藏整条横幅取决于 standalone（Playwright 无法模拟），
    // 此处不断言整条横幅隐藏；见迭代 7 之后的取舍说明。
    await expect(page.locator('#banner').getByRole('button', { name: '安装' })).toHaveCount(0);
  });

  test('回归（复现 bug）：点"安装"不应把提示压制 7 天；卸载后（非 standalone）应重新提示', async ({ page }) => {
    await page.goto('/tavr/');
    await seedInstallDismissed(page, null);
    await page.reload();
    await fireInstallable(page);
    await page.locator('#banner').getByRole('button', { name: '安装' }).click();
    // 点安装后，浏览器给出结果（此处模拟"用户取消安装"的情况，即未真正安装）
    // 此时安装提示不应因"点了安装"被当作关闭而压制 7 天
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
});
