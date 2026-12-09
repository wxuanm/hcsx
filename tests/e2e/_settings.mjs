// 设置页折叠卡片：测试辅助（05 §7）。卡片默认收起，操作前先展开。
export async function openCard(page, key) {
  const d = page.locator(`#page-settings details[data-card="${key}"]`);
  if ((await d.getAttribute('open')) === null) await d.locator('summary').click();
}
