// 录入页：首次使用引导卡与"术后第 N 天"（05 §9）。规则在 core/onboarding.js；这里只做显示与按钮。
import { onboardingDue, postOpLine } from '../core/onboarding.js';

/**
 * @param {object} deps
 * @param {{get: Function, set: Function}} deps.meta
 * @param {() => Promise<string|null>} deps.surgeryDate   当前设置中的手术日期
 * @param {() => Date} [deps.now]
 * @param {() => void} deps.goSettings                    [去填写] 的跳转
 */
export function bindOnboarding({ meta, surgeryDate, now = () => new Date(), goSettings }) {
  const card = document.getElementById('onboard');
  const postOp = document.getElementById('post-op-day');

  document.getElementById('onboard-go').addEventListener('click', async () => {
    await markSeen();
    goSettings();
  });
  document.getElementById('onboard-later').addEventListener('click', async () => {
    await markSeen();
    card.hidden = true;
  });

  async function markSeen() {
    await meta.set('onboardingSeenAt', now().toISOString());
  }

  async function refresh() {
    const seenAt = (await meta.get('onboardingSeenAt')) ?? null;
    const sd = await surgeryDate();
    card.hidden = !onboardingDue({ seenAt, surgeryDate: sd });
    const line = postOpLine({ surgeryDate: sd, today: now() });
    postOp.hidden = line == null;
    postOp.textContent = line ?? '';
  }

  return { refresh };
}
