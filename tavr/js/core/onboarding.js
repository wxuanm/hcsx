// 首次使用引导（05 §9）。纯函数，时间注入。
import { postOpDay, localDateKey } from './dates.js';

/**
 * 是否显示首次使用引导卡（05 §9）。
 * 只要用户点过 [去填写] 或 [以后再说]（seenAt 已记录），就不再显示；
 * 已填写手术日期时，引导的目的已达到，也不显示。
 * @param {{seenAt: string|null, surgeryDate?: string|null}} s
 */
export function onboardingDue({ seenAt, surgeryDate = null }) {
  if (seenAt) return false;
  if (surgeryDate) return false;
  return true;
}

/**
 * 录入页"术后第 N 天"一行（05 §9）。未设置手术日期时返回 null，此时整行不显示。
 * @param {{surgeryDate: string|null, today: Date}} p
 */
export function postOpLine({ surgeryDate, today }) {
  const n = postOpDay(surgeryDate, localDateKey(today));
  if (n == null) return null;
  return `术后第 ${n} 天`;
}
