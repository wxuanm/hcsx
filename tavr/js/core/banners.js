// 首页横幅（05 §8、FR-BACKUP-04、FR-PWA-05、FR-PWA-04）。纯函数，now 注入。
// 同时最多显示 1 条，优先级：微信 > 更新 > 备份 > 安装。
import { localDateKey } from './dates.js';

const DAY_MS = 86_400_000;
const BACKUP_DAYS = 7;
const INSTALL_REPROMPT_DAYS = 7;

/**
 * FR-BACKUP-04：距上次备份 ≥ 7 天 且 有新记录 时提醒；当天已"稍后提醒"则不显示。
 * 从未备份时，以最早记录的时间计算（有记录满 7 天才提醒）。
 */
export function backupReminder({ records, lastBackupAt, snoozedOn, recordsChangedSinceBackup, now }) {
  if (!recordsChangedSinceBackup || records.length === 0) return { show: false };
  if (snoozedOn && snoozedOn === localDateKey(now)) return { show: false };

  const since = lastBackupAt
    ? Date.parse(lastBackupAt)
    : Math.min(...records.map((r) => Date.parse(r.measuredAt)));
  const days = (now.getTime() - since) / DAY_MS;
  return { show: days >= BACKUP_DAYS, days: Math.floor(days) };
}

/**
 * 选出本次显示的横幅（只返回最高优先级的一条，或 null）。
 * @param {{wechat, updateReady, backupDue, installPrompt, installDismissedAt?, now?}} s
 */
export function pickBanner(s) {
  if (s.wechat) return { kind: 'wechat' };
  if (s.updateReady) return { kind: 'update' };
  if (s.backupDue) return { kind: 'backup' };
  if (s.installPrompt) {
    const dismissed = s.installDismissedAt ? Date.parse(s.installDismissedAt) : null;
    const now = s.now ? s.now.getTime() : Date.now();
    if (dismissed === null || now - dismissed >= INSTALL_REPROMPT_DAYS * DAY_MS) {
      return { kind: 'install' };
    }
  }
  return null;
}
