import { expect } from '@playwright/test';
// 设置页折叠卡片：测试辅助（05 §7）。卡片默认收起，操作前先展开。
export async function openCard(page, key) {
  // 先等设置页可见：页面在卡片状态就绪后才显示（app.js 的 route），读取更早会得到旧状态
  await expect(page.locator('#page-settings')).toBeVisible();
  const d = page.locator(`#page-settings details[data-card="${key}"]`);
  // 只在卡片确实收起时点击，并等待其真正展开。
  const isOpen = async () => (await d.getAttribute('open')) !== null;
  if (!(await isOpen())) await d.locator('summary').click();
  await expect(d).toHaveAttribute('open', '');
}
