// 迭代 4 端到端（07 §2.11）：设置（阈值与一致性、一键应用、字号）、首页横幅、用药、患者信息。
// 测试数据全部虚构。
import { test, expect } from '@playwright/test';
import { openCard } from './_settings.mjs';

const goSettings = async (page) => {
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  for (const key of ['font', 'patient', 'meds', 'thresholds', 'backup', 'about']) await openCard(page, key);
};
const thresholdInput = (page, key) => page.locator(`#threshold-form input[name="${key}"]`);

test('T-E2E-12 阈值设置违反一致性约束时无法保存并提示，且不部分保存', async ({ page }) => {
  await goSettings(page);
  // 把心率偏低阈值设为 40（不高于紧急下限 40）
  await thresholdInput(page, 'hr.low').fill('40');
  await page.locator('#threshold-form').getByRole('button', { name: '保存阈值' }).click();

  await expect(page.locator('#threshold-status')).toContainText('阈值未保存');
  await expect(page.locator('[data-error-for="hr.low"]')).toBeVisible();

  // 重新打开页面后，设置仍为默认值
  await page.reload();
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'thresholds');
  await expect(thresholdInput(page, 'hr.low')).toHaveValue('50');
});

test('T-E2E-12b 阈值超出可调范围（hr.low = 90）→ 无法保存', async ({ page }) => {
  await goSettings(page);
  await thresholdInput(page, 'hr.low').fill('90');
  await page.locator('#threshold-form').getByRole('button', { name: '保存阈值' }).click();
  await expect(page.locator('[data-error-for="hr.low"]')).toContainText('可设置的范围是 35–80');
});

test('T-E2E-21 设起搏下限 L = 55 → 一键应用 → hr.low 变为 50，来源仍为"通用默认"', async ({ page }) => {
  await goSettings(page);
  const patient = page.locator('#patient-form');
  await patient.getByLabel('装有起搏器', { exact: false }).check();
  await patient.getByLabel('起搏下限频率（次/分，可选）', { exact: true }).fill('55');
  await patient.getByRole('button', { name: '保存患者信息' }).click();

  await expect(page.locator('#pacemaker-hint')).toContainText('建议将心率偏低阈值设为 50');
  await page.locator('#apply-pacemaker').click();
  await openCard(page, 'thresholds');

  await expect(thresholdInput(page, 'hr.low')).toHaveValue('50');
  await expect(page.locator('select[name="source:hr.low"]')).toHaveValue('default');
});

test('T-E2E-FR-SET-04 字号切换为"特大"后，根元素带 data-font，录入页无横向滚动（T-E2E-11）', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await goSettings(page);
  await page.getByRole('radio', { name: '特大', exact: true }).check();
  await expect(page.locator('html')).toHaveAttribute('data-font', 'xlarge');
  await page.getByRole('link', { name: '录入', exact: true }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('T-E2E-SET-02 用药清单可添加与删除', async ({ page }) => {
  await goSettings(page);
  const med = page.locator('#med-form');
  await med.getByPlaceholder('药名').fill('阿司匹林');
  await med.getByPlaceholder('剂量与用法（如 100mg 每日 1 次）').fill('100mg 每日 1 次');
  await med.getByRole('button', { name: '+ 添加药物' }).click();
  await expect(page.locator('.med-list')).toContainText('阿司匹林');
  await page.locator('.med-row').first().getByRole('button', { name: '删除' }).click();
  await expect(page.locator('.med-list .med-row')).toHaveCount(0);
});

test('T-E2E-SET-05 设置页显示版本号、记录总数与存储状态', async ({ page }) => {
  await goSettings(page);
  await expect(page.locator('[data-section="backup-info"]')).toContainText('记录总数');
  // 版本号随发布变化：只断言格式，并与 version.js 的值一致（T-PWA-02 保证 sw.js 同步）
  await expect(page.locator('[data-section="about"]')).toContainText(/版本 \d+\.\d+\.\d+/);
  await expect(page.locator('#persist-status')).toHaveCount(1);
});

test('T-E2E-ABOUT 关于页含免责声明与"不向其他患者推广"说明', async ({ page }) => {
  await goSettings(page);
  await expect(page.locator('[data-section="about"]')).toContainText('不是医疗器械');
  await expect(page.locator('[data-section="about"]')).toContainText('不向其他患者推广');
});

test('T-STAT-05（E2E）首页备份提醒：从未备份且有记录满 7 天 → 显示横幅；"稍后提醒"后当天不再显示', async ({ page }) => {
  // 预置一条 8 天前的记录（虚构）与"有新记录"标记，然后刷新
  await page.goto('/tavr/');
  await page.evaluate(async () => {
    const open = indexedDB.open('tavr-monitor', 1);
    await new Promise((res, rej) => { open.onsuccess = res; open.onerror = rej; });
    const db = open.result;
    const tx = db.transaction(['records', 'meta'], 'readwrite');
    const past = new Date(Date.now() - 8 * 86400_000);
    tx.objectStore('records').put({
      id: 'old-1', measuredAt: past.toISOString(), period: 'morning', sys: 120, dia: 80, hr: 70,
      weight: null, temp: null, symptoms: [], alerts: [], createdAt: past.toISOString(), updatedAt: past.toISOString(),
      valueConfirmed: false, lastRevision: null, symptomOther: '', recorder: 'patient', note: '', thresholdsSnapshot: {},
    });
    tx.objectStore('meta').put({ key: 'recordsChangedSinceBackup', value: true });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
    db.close();
  });
  await page.reload();
  const banner = page.locator('#banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('距上次备份已超过 7 天');
  await banner.getByRole('button', { name: '稍后提醒' }).click();
  // 备份提醒当天不再出现；横幅位让给下一优先级（安装引导，05 §8：同时最多 1 条）
  await expect(page.locator('#banner')).not.toContainText('距上次备份');
  await page.reload();
  await expect(page.locator('#banner')).not.toContainText('距上次备份');
});

test('T-ENV-03（E2E）横幅唯一：备份与安装同时满足时只显示备份', async ({ page }) => {
  await page.goto('/tavr/');
  await page.evaluate(async () => {
    const open = indexedDB.open('tavr-monitor', 1);
    await new Promise((res, rej) => { open.onsuccess = res; open.onerror = rej; });
    const db = open.result;
    const tx = db.transaction(['records', 'meta'], 'readwrite');
    const past = new Date(Date.now() - 8 * 86400_000);
    tx.objectStore('records').put({
      id: 'old-2', measuredAt: past.toISOString(), period: 'morning', sys: 120, dia: 80, hr: 70,
      weight: null, temp: null, symptoms: [], alerts: [], createdAt: past.toISOString(), updatedAt: past.toISOString(),
      valueConfirmed: false, lastRevision: null, symptomOther: '', recorder: 'patient', note: '', thresholdsSnapshot: {},
    });
    tx.objectStore('meta').put({ key: 'recordsChangedSinceBackup', value: true });
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
    db.close();
  });
  await page.reload();
  await expect(page.locator('#banner .banner-text')).toHaveCount(1);
  await expect(page.locator('#banner .banner-text')).toContainText('备份');
});
