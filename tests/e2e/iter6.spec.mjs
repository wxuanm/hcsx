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
  const line7 = w.locator('[data-weight-line="7"]');
  await expect(line7).toContainText('+1.6 kg');
  await expect(line7).not.toContainText('⚠');
  await expect(w.locator('[data-weight-line="3"]')).toContainText('暂无可比记录');

  await seed(page, [row(-2, 8, { weight: 60.0 }), row(0, 7, { weight: 61.6 })]);
  await page.getByRole('link', { name: '录入', exact: true }).click();
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(w.locator('[data-weight-line="3"]')).toContainText('+1.6 kg ⚠');
  await expect(w.locator('[data-weight-line="7"]')).not.toContainText('⚠');
});

// ---- 趋势图第二步第一批（FR-TREND-11~13/15、05 §4.5~4.7、§4.11）----

const span = (page, name) => page.getByRole('radiogroup', { name: '时间范围' }).getByRole('radio', { name }).check();

test('T-E2E-43 30 天按日聚合（平均点 + 竖线）；7 天早上实心、晚上空心；时段图例只在 7 天', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [
    row(-1, 8, { sys: 118, dia: 74 }), row(-1, 14, { sys: 130, dia: 80 }), row(-1, 20, { sys: 136, dia: 82 }),
  ]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const bp = page.locator('[data-chart="血压"]');
  await expect(bp.locator('svg')).toHaveAttribute('data-aggregate', 'none');
  await expect(bp.locator('svg circle[data-shape="circle"]')).toHaveCount(6);
  await expect(bp.locator('svg circle[data-fill="solid"]')).toHaveCount(2);
  await expect(bp.locator('svg circle[data-fill="hollow"]')).toHaveCount(4);
  await expect(bp.locator('.chart-legend')).toContainText('● 早上　○ 中午/晚上');

  await span(page, '30 天');
  await expect(bp.locator('svg')).toHaveAttribute('data-aggregate', 'day');
  await expect(bp.locator('svg circle[data-shape="circle"]')).toHaveCount(2);
  await expect(bp.locator('svg line.range[data-field="sys"]')).toHaveCount(1);
  await expect(bp.locator('svg line.range[data-field="dia"]')).toHaveCount(1);
  await expect(bp.locator('svg circle[data-fill="hollow"]')).toHaveCount(0);
  await expect(bp.locator('.chart-legend')).not.toContainText('早上');
  await expect(bp.locator('.chart-legend')).toContainText('每日平均');

  await span(page, '7 天');
  await expect(bp.locator('svg circle[data-shape="circle"]')).toHaveCount(6);
});

test('T-E2E-44 文字摘要显示在图上方，并作为读屏说明；汇总页缩略图不显示摘要行', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-2, 8, { sys: 146, dia: 92, hr: 48 }), row(-1, 8, { sys: 118, dia: 70, hr: 80 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const bp = page.locator('[data-chart="血压"]');
  await expect(bp.locator('.chart-summary')).toHaveText('共 2 次 · 收缩压 118–146 · 舒张压 70–92 mmHg · 1 次超出提示范围');
  const label = await bp.locator('svg').getAttribute('aria-label');
  expect(label).toBe('血压趋势图：共 2 次 · 收缩压 118–146 · 舒张压 70–92 mmHg · 1 次超出提示范围');
  await expect(page.locator('[data-chart="心率"] .chart-summary')).toHaveText('共 2 次 · 48–80 次/分 · 1 次超出提示范围');

  await page.getByRole('link', { name: '汇总', exact: true }).click();
  const thumb = page.locator('[data-thumb="血压"]');
  await expect(thumb).toBeVisible();
  await expect(thumb.locator('.chart-summary')).toHaveCount(0);
  expect(await thumb.locator('svg').getAttribute('aria-label')).toContain('血压趋势图：共 2 次');
});

test('T-E2E-48 体重图：提醒虚线与图例；3 天增幅 1.6 的点为 ▲', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-3, 8, { weight: 60.0 }), row(-2, 8, { weight: 61.0 }), row(0, 8, { weight: 61.6 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const w = page.locator('[data-chart="体重"]');
  await expect(w.locator('svg path.step-line')).toHaveCount(1);
  await expect(w.locator('svg [data-step]')).toHaveCount(2);
  await expect(w.locator('svg [data-step]').first()).toHaveAttribute('data-step', '61.5');
  await expect(w.locator('.chart-legend')).toContainText('虚线：较近 3 天最低值 + 1.5 kg');
  await expect(w.locator('svg [data-shape="triangle"]')).toHaveCount(1);
  await expect(w.locator('.chart-summary')).toContainText('1 次超出提示范围');

  await span(page, '30 天');
  await expect(w.locator('svg .step-line')).toHaveCount(0);
  await expect(w.locator('.chart-legend')).not.toContainText('虚线');
});

test('T-E2E-49 1 万条虚构记录：切到"全部"后四张图 ≤ 1 秒渲染完成（开发机测量，真机以 UAT 为准）', async ({ page }) => {
  await page.goto('/tavr/');
  // 约 9 年、每天 3 条，全部虚构；直接在页面内生成以免传输大数组
  await page.evaluate(async () => {
    const open = indexedDB.open('tavr-monitor', 1);
    await new Promise((res, rej) => { open.onsuccess = res; open.onerror = rej; });
    const db = open.result;
    const tx = db.transaction(['records'], 'readwrite');
    const rs = tx.objectStore('records');
    rs.clear();
    const pad = (n) => String(n).padStart(2, '0');
    const iso = (d) => {
      const off = -d.getTimezoneOffset();
      const s = off >= 0 ? '+' : '-';
      const a = Math.abs(off);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00:00${s}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
    };
    const start = new Date();
    start.setDate(start.getDate() - 3333);
    let n = 0;
    for (let i = 0; i < 3334; i += 1) {
      for (const h of [8, 14, 20]) {
        const d = new Date(start);
        d.setDate(d.getDate() + i);
        d.setHours(h, 0, 0, 0);
        const at = iso(d);
        rs.put({
          id: `p${n++}`, measuredAt: at, period: h < 12 ? 'morning' : h < 18 ? 'noon' : 'evening',
          sys: 110 + (i % 40), dia: 70 + (i % 25), hr: 60 + (i % 30), weight: h === 8 ? 60 + (i % 20) / 10 : null,
          temp: h === 14 ? 36.3 + (i % 8) / 10 : null,
          symptoms: [], strokeOnsetAt: null, valueConfirmed: false, lastRevision: null, symptomOther: '', recorder: 'patient',
          note: '', alerts: [], thresholdsSnapshot: {}, createdAt: at, updatedAt: at,
        });
      }
    }
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
    db.close();
  });
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(page.locator('[data-chart="体温"] svg')).toBeVisible();
  const t0 = Date.now();
  await span(page, '全部');
  await expect(page.locator('[data-chart="体温"] svg')).toHaveAttribute('data-aggregate', 'week');
  const ms = Date.now() - t0;
  console.log(`PERF trend-all-10k: ${ms} ms`);
  expect(ms).toBeLessThanOrEqual(1000);
  const sysPoints = await page.locator('[data-chart="血压"] svg circle[data-shape="circle"]').count();
  expect(sysPoints).toBeLessThanOrEqual(2 * 530);
});

// ---- 趋势图第二步第二批（FR-TREND-05/06/14、05 §4.8~4.10）----

test('T-E2E-46 点按绘图区：图下信息行显示所选测量；再点同一处隐藏；aria-live 为 polite', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { sys: 132, dia: 86 }), row(0, 8, { sys: 118, dia: 72 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const bp = page.locator('[data-chart="血压"]');
  const info = bp.locator('.chart-info');
  await expect(info).toBeHidden();
  const svg = bp.locator('svg');
  const box = await svg.boundingBox();
  // 点在绘图区中部偏左（靠近较早的那次测量）
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await expect(info).toBeVisible();
  await expect(info).toHaveAttribute('aria-live', 'polite');
  await expect(info).toContainText('血压');
  await expect(bp.locator('svg .tap-cursor')).toHaveCount(1);
  // 再点同一处 → 隐藏
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await expect(info).toBeHidden();
  await expect(bp.locator('svg .tap-cursor')).toHaveCount(0);
});

test('T-E2E-46b 切换时间范围后信息行隐藏', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(0, 8, { sys: 118, dia: 72 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const bp = page.locator('[data-chart="血压"]');
  const box = await bp.locator('svg').boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(bp.locator('.chart-info')).toBeVisible();
  await span(page, '30 天');
  await expect(bp.locator('.chart-info')).toBeHidden();
});

test('T-E2E-47 设置手术日期为 3 天前 → 7 天范围的四张图都出现"手术"竖线；10 天前 → 7 天范围不出现，30 天出现', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { sys: 128, dia: 80, hr: 72, weight: 61.2, temp: 36.6 })]);
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'patient');
  const surgery = (d) => {
    const x = new Date();
    x.setDate(x.getDate() - d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };
  await page.locator('#patient-form input[name="surgeryDate"]').fill(surgery(3));
  await page.locator('#patient-form').getByRole('button', { name: /保存/ }).first().click();
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  for (const name of ['血压', '心率', '体重', '体温']) {
    await expect(page.locator(`[data-chart="${name}"] svg .surgery-line`)).toHaveCount(1);
    await expect(page.locator(`[data-chart="${name}"] svg .tick-surgery`)).toHaveText('手术');
  }

  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'patient');
  await page.locator('#patient-form input[name="surgeryDate"]').fill(surgery(10));
  await page.locator('#patient-form').getByRole('button', { name: /保存/ }).first().click();
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  await expect(page.locator('[data-chart="血压"] svg .surgery-line')).toHaveCount(0);
  await span(page, '30 天');
  await expect(page.locator('[data-chart="血压"] svg .surgery-line')).toHaveCount(1);
});

test('T-E2E-45 按实际宽度绘制：360px 与 600px 视口下 SVG 的 viewBox 宽等于卡片内容区宽；特大字号时图高随根字号变化', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { sys: 128, dia: 80 })]);
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const bp = page.locator('[data-chart="血压"]');
  const w360 = await bp.locator('svg').evaluate((s) => s.viewBox.baseVal.width);
  const box360 = await bp.locator('svg').boundingBox();
  expect(Math.abs(w360 - box360.width)).toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 600, height: 800 });
  await expect.poll(() => bp.locator('svg').evaluate((s) => s.viewBox.baseVal.width)).toBeGreaterThan(w360);

  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await openCard(page, 'font');
  await page.getByRole('radio', { name: '特大', exact: true }).check();
  await page.getByRole('link', { name: '趋势', exact: true }).click();
  const hXlarge = await bp.locator('svg').evaluate((s) => s.viewBox.baseVal.height);
  expect(hXlarge).toBeGreaterThan(200);

  // 汇总页缩略图：窄屏单列，宽屏 2×2（05 §4.8）
  await page.getByRole('link', { name: '汇总', exact: true }).click();
  const cols = () => page.locator('.thumb-grid').evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(' ').length);
  await expect.poll(cols).toBe(1);
  await page.setViewportSize({ width: 600, height: 800 });
  await expect.poll(cols).toBe(2);
});

test('T-E2E-44b 汇总页缩略图静态：不显示点选信息行', async ({ page }) => {
  await page.goto('/tavr/');
  await seed(page, [row(-1, 8, { sys: 128, dia: 80 })]);
  await page.getByRole('link', { name: '汇总', exact: true }).click();
  const thumb = page.locator('[data-thumb="血压"]');
  await expect(thumb.locator('.chart-info')).toHaveCount(0);
});
