// 迭代 6 端到端（07 §2.11）：趋势页（切换、参考范围、▲ 标记、体重变化）、汇总页（统计表、覆盖、阈值、症状、需关注、打印）。
// 测试数据全部虚构。数据通过 IndexedDB 直接写入，避免受 10 分钟重复提示影响。
import { test, expect } from '@playwright/test';
import { openCard } from './_settings.mjs';

const seed = (page, rows) =>
  page.evaluate(async (rows) => {
    const open = indexedDB.open('tavr-monitor', 1);
    await new Promise((res, rej) => { open.onsuccess = res; open.onerror = rej; });
    const db = open.result;
    const tx = db.transaction(['records', 'settings'], 'readwrite');
    const rs = tx.objectStore('records');
    rs.clear();
    for (const r of rows) rs.put(r);
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
    db.close();
  }, rows);

// 生成一条虚构记录；day 为相对今天的天数（负数表示过去）
const row = (daysAgo, hour, over = {}) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAgo);
  d.setHours(hour, 0, 0, 0);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00${tzOffset(d)}`;
  return {
    id: `s-${daysAgo}-${hour}-${Math.random().toString(36).slice(2, 7)}`,
    measuredAt: iso,
    period: hour < 12 ? 'morning' : hour < 18 ? 'noon' : 'evening',
    sys: null, dia: null, hr: null, weight: null, temp: null,
    symptoms: [], strokeOnsetAt: null, valueConfirmed: false, lastRevision: null,
    symptomOther: '', recorder: 'patient', note: '', alerts: [], thresholdsSnapshot: {},
    createdAt: iso, updatedAt: iso, ...over,
  };
};
function tzOffset(d) {
  const off = -d.getTimezoneOffset();
  const s = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return `${s}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

test('T-E2E-TREND-01 趋势页：四张图（血压、心率、体重、体温）与时间范围切换（7 天 / 30 天 / 全部）', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { sys: 128, dia: 80, hr: 72 }), row(-2, 8, { weight: 61.2, temp: 36.6 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();

  for (const name of ['血压', '心率', '体重', '体温']) {
    await expect(page.locator(`[data-chart="${name}"]`)).toBeVisible();
  }
  const radios = page.getByRole('radiogroup', { name: '时间范围' });
  await expect(radios.getByRole('radio', { name: '7 天' })).toBeChecked();
  await radios.getByRole('radio', { name: '30 天' }).check();
  await expect(radios.getByRole('radio', { name: '30 天' })).toBeChecked();
  await radios.getByRole('radio', { name: '全部' }).check();
  await expect(radios.getByRole('radio', { name: '全部' })).toBeChecked();
});

test('T-E2E-TREND-02 参考范围图例为"参考范围（当前设置）"；超阈值点用 ▲ 标记（形状 + 颜色）', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { temp: 38.5 }), row(-2, 8, { temp: 36.5 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const temp = page.locator('[data-chart="体温"]');
  await expect(temp).toContainText('参考范围（当前设置）');
  await expect(temp.locator('svg [data-shape="triangle"]')).toHaveCount(1);
  await expect(temp.locator('svg [data-shape="circle"]')).toHaveCount(1);
});

test('T-E2E-TREND-03 体重图下方显示较近 3 天与 7 天最低值变化', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-3, 8, { weight: 60.0 }), row(-1, 8, { weight: 61.4 }), row(0, 7, { weight: 61.6 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const w = page.locator('[data-chart="体重"]');
  await expect(w).toContainText('较近 3 天最低值');
  await expect(w).toContainText('+1.6 kg');
});

test('T-E2E-TREND-04 无数据时显示"还没有记录"', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, []);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(page.locator('#trend-empty')).toContainText('还没有记录');
});

test('T-E2E-09 汇总页：统计表、4 张缩略图存在；打印样式隐藏导航与按钮（print 媒体）', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { sys: 128, dia: 80, hr: 70, weight: 61.2, temp: 36.6 }), row(-2, 19, { sys: 140, dia: 88, hr: 80 })]);
  await page.getByRole('link', { name: '汇总', exact: true }).click();
  await expect(page.locator('#report-table')).toBeVisible();
  for (const name of ['血压', '心率', '体重', '体温']) {
    await expect(page.locator(`[data-thumb="${name}"]`)).toBeVisible();
  }
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.bottom-nav')).toBeHidden();
  await expect(page.getByRole('button', { name: '打印 / 存为 PDF' })).toBeHidden();
});

test('T-E2E-22 汇总页含时段行、数据覆盖（有记录天数与缺测日期）、阈值清单及来源、未询问计数', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [
    row(-1, 7, { sys: 120, dia: 80, hr: 70, symptoms: ['none'] }),
    row(-2, 19, { sys: 130, dia: 85, hr: 75, symptoms: [] }),
    row(-4, 8, { sys: 125, dia: 82, hr: 72, symptoms: ['dizziness'] }),
  ]);
  await page.getByRole('link', { name: '汇总', exact: true }).click();
  const report = page.locator('#report');
  await expect(report).toContainText('早');
  await expect(report).toContainText('午');
  await expect(report).toContainText('晚');
  await expect(report).toContainText('有记录');
  await expect(report).toContainText('缺测');
  await expect(report).toContainText('通用默认');
  await expect(report).toContainText('未询问 1');
  await expect(report).toContainText('今日无以上不适 1');
});

test('T-E2E-22b 汇总页：需关注事件不含"今日无以上不适"与"未询问"', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { symptoms: ['none'] }), row(-2, 8, { symptoms: [] })]);
  await page.getByRole('link', { name: '汇总', exact: true }).click();
  await expect(page.locator('#attention-list li')).toHaveCount(0);
});

test('T-E2E-39 汇总页需关注事件：症状显示中文名称，不出现症状代码', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { symptoms: ['stroke_signs'] }), row(-2, 19, { symptoms: ['chest_pain'] })]);
  await page.getByRole('link', { name: '汇总', exact: true }).click();
  const list = page.locator('#attention-list');
  await expect(list).toContainText('症状：肢体无力/口歪/说话不清');
  await expect(list).toContainText('症状：胸痛/胸闷');
  await expect(list).not.toContainText('stroke_signs');
  await expect(list).not.toContainText('chest_pain');
});

test('T-E2E-23 汇总页"想问医生的问题"卡片为块级盒子，边框完整包住文本框（无残留碎片边框）', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, []);
  await page.getByRole('link', { name: '汇总', exact: true }).click();
  const card = page.locator('#page-report label.card');
  await expect(card).toBeVisible();
  const r = await card.evaluate((n) => {
    const box = n.getBoundingClientRect();
    const ta = n.querySelector('#questions').getBoundingClientRect();
    return { display: getComputedStyle(n).display, rects: n.getClientRects().length, contains: box.top <= ta.top && box.bottom >= ta.bottom };
  });
  expect(r.display).toBe('block');
  expect(r.rects).toBe(1);
  expect(r.contains).toBe(true);
});

// ---- 趋势图第一步（FR-TREND-07~10、05 §4.1~4.4）----

test('T-E2E-40 血压图：Y 刻度、"收缩压""舒张压"、舒张压提示线；图例阈值随设置更新', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { sys: 128, dia: 80 }), row(0, 8, { sys: 132, dia: 78 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const bp = page.locator('[data-chart="血压"]');
  await expect(bp.locator('svg .tick-y').first()).toBeVisible();
  await expect(bp.locator('svg [data-end-label="sys"]')).toHaveText('收缩压');
  await expect(bp.locator('svg [data-end-label="dia"]')).toHaveText('舒张压');
  await expect(bp.locator('svg .threshold-line[data-threshold="90"]')).toHaveCount(1);
  await expect(bp.locator('.chart-legend')).toContainText('收缩压 90–140');
  await expect(bp.locator('.chart-legend')).toContainText('虚线：舒张压 90');

  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'thresholds');
  await page.locator('#threshold-form input[name="bp.sysHigh"]').fill('135');
  await page.locator('#threshold-form').getByRole('button', { name: '保存阈值' }).click();
  await expect(page.locator('#threshold-status')).not.toContainText('未保存');
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(page.locator('[data-chart="血压"] .chart-legend')).toContainText('收缩压 90–135');
});

test('T-E2E-41 缺测超过 36 小时折线断开；360px 宽、特大字号下刻度与线末名称不被裁切', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/tavr/');
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'font');
  await page.getByRole('radio', { name: '特大', exact: true }).check();
  await expect(page.locator('html')).toHaveAttribute('data-font', 'xlarge');
  await seed(page, [
    row(-3, 8, { sys: 128, dia: 80 }), row(-3, 20, { sys: 124, dia: 76 }),
    row(0, 8, { sys: 132, dia: 82 }), row(0, 20, { sys: 126, dia: 78 }),
  ]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const bp = page.locator('[data-chart="血压"]');
  await expect(bp.locator('svg path[data-field="sys"]')).toHaveCount(2);
  await expect(bp.locator('svg path[data-field="dia"]')).toHaveCount(2);

  const r = await bp.evaluate((card) => {
    const box = card.getBoundingClientRect();
    const texts = [...card.querySelectorAll('svg text')].map((t) => t.getBoundingClientRect());
    return {
      inside: texts.every((t) => t.left >= box.left - 0.5 && t.right <= box.right + 0.5),
      count: texts.length,
      noScroll: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  expect(r.count).toBeGreaterThan(5);
  expect(r.inside).toBe(true);
  expect(r.noScroll).toBe(true);
});

test('T-E2E-42 体重：7 天行基准用到时间范围外的 D−7，并与 wt.gain7d 比较；3 天行与 wt.gain3d 比较', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-7, 8, { weight: 60.0 }), row(0, 7, { weight: 61.6 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const w = page.locator('[data-chart="体重"]');
  const line7 = w.locator('p', { hasText: '较近 7 天最低值' });
  await expect(line7).toContainText('+1.6 kg');
  await expect(line7).not.toContainText('⚠');
  await expect(w.locator('p', { hasText: '较近 3 天最低值' })).toContainText('暂无可比记录');

  await seed(page, [row(-2, 8, { weight: 60.0 }), row(0, 7, { weight: 61.6 })]);
  await page.getByRole('link', { name: '录入', exact: true }).click();
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(w.locator('p', { hasText: '较近 3 天最低值' })).toContainText('+1.6 kg ⚠');
  await expect(w.locator('p', { hasText: '较近 7 天最低值' })).not.toContainText('⚠');
});
