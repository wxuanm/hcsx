// 设置页折叠卡片（05 §7、T-E2E-27）。测试数据全部虚构。
import { test, expect } from '@playwright/test';

const ORDER = ['font', 'patient', 'meds', 'thresholds', 'backup', 'about', 'import', 'clear'];
const card = (page, key) => page.locator(`#page-settings details[data-card="${key}"]`);

test('T-E2E-27 设置页卡片默认收起并显示摘要，顺序正确，全部收起时不超过一屏', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await page.goto('/tavr/#/settings');
  const keys = await page.locator('#page-settings details[data-card]').evaluateAll((ns) => ns.map((n) => n.dataset.card));
  expect(keys).toEqual(ORDER);
  await expect(card(page, 'about').locator('summary')).toContainText(/版本 \d/);

  // 未填手术日期：患者信息默认展开，其余收起
  await expect(card(page, 'patient')).toHaveAttribute('open', '');
  for (const k of ORDER.filter((k) => k !== 'patient')) {
    await expect(card(page, k)).not.toHaveAttribute('open', '');
  }
  await expect(card(page, 'font').locator('summary')).toContainText('大');
  await expect(card(page, 'patient').locator('summary')).toContainText('尚未填写手术日期');
  await expect(card(page, 'meds').locator('summary')).toContainText('尚未添加');
  await expect(card(page, 'thresholds').locator('summary')).toContainText('17 项 · 医嘱 0 项');
  await expect(card(page, 'backup').locator('summary')).toContainText('共 0 条 · 尚未备份');
  await expect(card(page, 'about').locator('summary')).toContainText(/版本 \d+\.\d+\.\d+/);

  // 收起患者信息后，整页不超过一屏
  await card(page, 'patient').locator('summary').click();
  await expect(card(page, 'patient')).not.toHaveAttribute('open', '');
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(h).toBeLessThanOrEqual(860);

  // 点标题展开阈值，可见输入框；再点收起
  await card(page, 'thresholds').locator('summary').click();
  await expect(page.locator('#threshold-form input[name="hr.low"]')).toBeVisible();
  await card(page, 'thresholds').locator('summary').click();
  await expect(page.locator('#threshold-form input[name="hr.low"]')).toBeHidden();
});

test('T-E2E-27 填写手术日期后患者信息卡收起，摘要显示术后天数；保存后该卡保持展开', async ({ page }) => {
  await page.goto('/tavr/#/settings');
  await page.locator('#patient-form input[name="surgeryDate"]').fill('2026-11-20');
  await page.locator('#patient-form').getByRole('button', { name: '保存患者信息' }).click();
  await expect(card(page, 'patient')).toHaveAttribute('open', '');
  await expect(card(page, 'patient').locator('summary')).toContainText('手术 2026-11-20 · 术后第');
  await page.reload();
  await expect(card(page, 'patient')).not.toHaveAttribute('open', '');
});

test('T-E2E-27 阈值按心率/血压/体重/体温分组', async ({ page }) => {
  await page.goto('/tavr/#/settings');
  await card(page, 'thresholds').locator('summary').click();
  // 自动重试的断言：等设置页渲染完成后再比对
  await expect(page.locator('#threshold-form .threshold-group > legend')).toHaveText([/^心率/, /^血压/, /^体重/, /^体温/]);
});

test('T-E2E-27 首页备份横幅 [去备份] → 设置页"数据与备份"卡展开', async ({ page }) => {
  await page.goto('/tavr/');
  await page.evaluate(async () => {
    const open = indexedDB.open('tavr-monitor', 1);
    await new Promise((res, rej) => { open.onsuccess = res; open.onerror = rej; });
    const db = open.result;
    const tx = db.transaction(['records', 'meta'], 'readwrite');
    const past = new Date(Date.now() - 8 * 86400_000);
    tx.objectStore('records').put({
      id: 'old-c', measuredAt: past.toISOString(), period: 'morning', sys: 120, dia: 80, hr: 70,
      weight: null, temp: null, symptoms: [], alerts: [], createdAt: past.toISOString(), updatedAt: past.toISOString(),
      valueConfirmed: false, lastRevision: null, symptomOther: '', recorder: 'patient', note: '', thresholdsSnapshot: {},
    });
    tx.objectStore('meta').put({ key: 'recordsChangedSinceBackup', value: true });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
    db.close();
  });
  await page.reload();
  await page.locator('#banner').getByRole('button', { name: '去备份' }).click();
  await expect(card(page, 'backup')).toHaveAttribute('open', '');
  await expect(page.locator('#backup-form input[name="pw"]')).toBeVisible();
});

test('T-E2E-27 展开后卡片内的按钮与输入框不超出卡片边框（含"读取备份""清除全部数据"）', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await page.goto('/tavr/#/settings');
  await expect(card(page, 'about').locator('summary')).toContainText(/版本 \d/);
  for (const key of ORDER) {
    const d = card(page, key);
    if ((await d.getAttribute('open')) === null) await d.locator('summary').click();
  }
  const overflow = await page.evaluate(() => {
    const bad = [];
    for (const d of document.querySelectorAll('#page-settings details[data-card]')) {
      const box = d.getBoundingClientRect();
      for (const n of d.querySelectorAll('button, input:not([type="radio"]):not([type="checkbox"]), select, textarea')) {
        const r = n.getBoundingClientRect();
        if (r.width === 0) continue;
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5) bad.push(`${d.dataset.card}:${n.id || n.name || n.textContent.trim()}`);
      }
    }
    return bad;
  });
  expect(overflow).toEqual([]);
});
