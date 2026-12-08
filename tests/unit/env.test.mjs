import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectEnv, bannerFor, INSTALL_REPROMPT_DAYS } from '../../tavr/js/core/env.js';
import { pickBanner } from '../../tavr/js/core/banners.js';

const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const EDGE_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 EdgA/130.0.0.0';
const WECHAT = 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UP1A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.47.2560(0x28002F3B) Process/tools WeChat/arm64 Weixin NetType/WIFI Language/zh_CN';

test('T-ENV-01 微信 UA → wechat: true；Chrome / Edge 安卓 UA → false', () => {
  assert.equal(detectEnv({ userAgent: WECHAT, standalone: false }).wechat, true);
  assert.equal(detectEnv({ userAgent: CHROME_ANDROID, standalone: false }).wechat, false);
  assert.equal(detectEnv({ userAgent: EDGE_ANDROID, standalone: false }).wechat, false);
});

test('T-ENV-02 standalone 媒体查询结果为 true → installed: true；否则 false', () => {
  assert.equal(detectEnv({ userAgent: CHROME_ANDROID, standalone: true }).installed, true);
  assert.equal(detectEnv({ userAgent: CHROME_ANDROID, standalone: false }).installed, false);
  // iOS 的 navigator.standalone 同样视为已安装
  assert.equal(detectEnv({ userAgent: CHROME_ANDROID, standalone: false, navigatorStandalone: true }).installed, true);
});

test('T-ENV-03 横幅优先级：微信 > 更新 > 备份 > 安装；同时满足时只返回最高的', () => {
  const now = new Date(2026, 11, 14, 9, 0);
  const all = {
    wechat: true, updateReady: true, backupDue: true, installPrompt: true,
    installDismissedAt: null, now,
  };
  assert.equal(bannerFor(all).kind, 'wechat');
  assert.equal(bannerFor({ ...all, wechat: false }).kind, 'update');
  assert.equal(bannerFor({ ...all, wechat: false, updateReady: false }).kind, 'backup');
  assert.equal(bannerFor({ ...all, wechat: false, updateReady: false, backupDue: false }).kind, 'install');
  assert.equal(bannerFor({ ...all, wechat: false, updateReady: false, backupDue: false, installPrompt: false }), null);
});

test('T-ENV-03 bannerFor 与 pickBanner 结论一致（同一优先级规则，不重复实现）', () => {
  const now = new Date(2026, 11, 14, 9, 0);
  const s = { wechat: false, updateReady: true, backupDue: true, installPrompt: true, installDismissedAt: null, now };
  assert.equal(bannerFor(s).kind, pickBanner(s).kind);
});

test('T-ENV-04 安装引导：7 天内关闭过 → 不显示；第 7 天起显示', () => {
  const now = new Date(2026, 11, 14, 9, 0);
  const sixDaysAgo = new Date(now.getTime() - 6 * 86_400_000).toISOString();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  assert.equal(INSTALL_REPROMPT_DAYS, 7);
  const base = { wechat: false, updateReady: false, backupDue: false, installPrompt: true, now };
  assert.equal(bannerFor({ ...base, installDismissedAt: sixDaysAgo }), null);
  assert.equal(bannerFor({ ...base, installDismissedAt: sevenDaysAgo }).kind, 'install');
});

test('FR-PWA-04 微信内打开：提示"请用 Chrome/Edge 打开"，且横幅不可关闭（05 §8）', () => {
  const b = bannerFor({ wechat: true, updateReady: false, backupDue: false, installPrompt: false, now: new Date() });
  assert.equal(b.kind, 'wechat');
  assert.equal(b.dismissible, false);
});

test('FR-PWA-04 已安装（standalone）时不显示安装引导', () => {
  assert.equal(bannerFor({ wechat: false, updateReady: false, backupDue: false, installPrompt: false, installed: true, now: new Date() }), null);
});
