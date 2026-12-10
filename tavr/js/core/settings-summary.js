// 设置页折叠卡片的摘要文案与默认展开规则（05 §7、T-MODEL-23）。纯函数，today 注入。
import { localDateKey, postOpDay } from './dates.js';

export const FONT_LABEL = { normal: '标准', large: '大', xlarge: '特大' };

/**
 * @param {{settings: object, recordCount: number, lastBackupAt: string|null|undefined, version: string, today: Date}} p
 * @returns {{font: string, patient: string, meds: string, thresholds: string, backup: string, about: string}}
 */
export function settingsSummaries({ settings, recordCount, lastBackupAt, version, today }) {
  const sd = settings.patient?.surgeryDate ?? null;
  const patient = sd ? `手术 ${sd} · 术后第 ${postOpDay(sd, localDateKey(today))} 天` : '尚未填写手术日期';

  const medCount = settings.medications?.length ?? 0;
  const meds = medCount > 0 ? `${medCount} 种药` : '尚未添加';

  const entries = Object.values(settings.thresholds ?? {});
  const doctor = entries.filter((t) => t.source === 'doctor').length;
  const thresholds = `${entries.length} 项 · 医嘱 ${doctor} 项`;

  const backupPart = lastBackupAt ? `上次备份 ${localDateKey(new Date(lastBackupAt)).slice(5)}` : '尚未备份';
  const backup = `共 ${recordCount} 条 · ${backupPart}`;

  return {
    font: FONT_LABEL[settings.ui?.fontScale] ?? FONT_LABEL.large,
    patient,
    meds,
    thresholds,
    backup,
    about: `版本 ${version}`,
  };
}

/** 患者信息卡：未填手术日期时默认展开（引导首次填写），否则收起 */
export function patientOpenByDefault(settings) {
  return !settings.patient?.surgeryDate;
}
