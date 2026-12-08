import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupReminder, pickBanner } from '../../tavr/js/core/banners.js';
import { statusAlerts } from '../../tavr/js/core/status.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

const NOW = new Date(2026, 11, 14, 9, 0, 0);
const daysAgo = (d) => toLocalIso(new Date(NOW.getTime() - d * 86_400_000));
const rec = (measuredAt, extra = {}) => ({ id: measuredAt, measuredAt, period: 'morning', alerts: [], ...extra });

test('T-STAT-05 备份提醒：有新记录且距上次备份 ≥ 7 天 → 显示', () => {
  const r = backupReminder({ records: [rec(daysAgo(1))], lastBackupAt: daysAgo(7), snoozedOn: null, recordsChangedSinceBackup: true, now: NOW });
  assert.equal(r.show, true);
});

test('T-STAT-05 备份提醒：距上次备份不足 7 天 → 不显示', () => {
  const r = backupReminder({ records: [rec(daysAgo(1))], lastBackupAt: daysAgo(6), snoozedOn: null, recordsChangedSinceBackup: true, now: NOW });
  assert.equal(r.show, false);
});

test('T-STAT-05 备份提醒：当天已"稍后提醒" → 不显示', () => {
  const r = backupReminder({ records: [rec(daysAgo(1))], lastBackupAt: daysAgo(10), snoozedOn: '2026-12-14', recordsChangedSinceBackup: true, now: NOW });
  assert.equal(r.show, false);
});

test('T-STAT-05 备份提醒：从未备份且有记录满 7 天 → 显示；记录不足 7 天 → 不显示', () => {
  const old = backupReminder({ records: [rec(daysAgo(8))], lastBackupAt: null, snoozedOn: null, recordsChangedSinceBackup: true, now: NOW });
  assert.equal(old.show, true);
  const fresh = backupReminder({ records: [rec(daysAgo(2))], lastBackupAt: null, snoozedOn: null, recordsChangedSinceBackup: true, now: NOW });
  assert.equal(fresh.show, false);
});

test('FR-BACKUP-04 有新记录（recordsChangedSinceBackup）才提醒；没有新记录不提醒', () => {
  const r = backupReminder({ records: [rec(daysAgo(20))], lastBackupAt: daysAgo(20), snoozedOn: null, recordsChangedSinceBackup: false, now: NOW });
  assert.equal(r.show, false);
});

test('T-ENV-03 横幅优先级：微信 > 更新 > 备份 > 安装；同时满足时只返回最高的', () => {
  const all = { wechat: true, updateReady: true, backupDue: true, installPrompt: true };
  assert.equal(pickBanner(all).kind, 'wechat');
  assert.equal(pickBanner({ ...all, wechat: false }).kind, 'update');
  assert.equal(pickBanner({ ...all, wechat: false, updateReady: false }).kind, 'backup');
  assert.equal(pickBanner({ ...all, wechat: false, updateReady: false, backupDue: false }).kind, 'install');
  assert.equal(pickBanner({ wechat: false, updateReady: false, backupDue: false, installPrompt: false }), null);
});

test('T-ENV-04 安装引导：7 天内关闭过 → 不显示；第 7 天起显示', () => {
  const dismissed = new Date(NOW.getTime() - 6 * 86_400_000).toISOString();
  assert.equal(pickBanner({ wechat: false, updateReady: false, backupDue: false, installPrompt: true, installDismissedAt: dismissed, now: NOW }), null);
  const day7 = new Date(NOW.getTime() - 7 * 86_400_000).toISOString();
  assert.equal(pickBanner({ wechat: false, updateReady: false, backupDue: false, installPrompt: true, installDismissedAt: day7, now: NOW }).kind, 'install');
});

test('T-STAT-02~04 首页状态在迭代 4 中仍然通过（回归）', () => {
  const alerts = statusAlerts([rec(toLocalIso(new Date(NOW.getTime() - 48 * 3600_000)))], NOW);
  assert.equal(alerts[0].ruleId, 'AR-STAT-01');
});

test('安装引导：用户点"安装"（未关闭）不压制提示（FR-PWA-04 只规定"关闭"后 7 天）', () => {
  // installDismissedAt 仅由"关闭"写入；点"安装"不写入，因此 null → 仍显示
  const r = pickBanner({ wechat: false, updateReady: false, backupDue: false, installPrompt: true, installDismissedAt: null, now: new Date() });
  assert.equal(r.kind, 'install');
});

test('安装引导：已安装（appinstalled 记录）且当前 standalone → 不显示', () => {
  const r = pickBanner({ wechat: false, updateReady: false, backupDue: false, installPrompt: false, now: new Date() });
  assert.equal(r, null);
});
