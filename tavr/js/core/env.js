// 运行环境检测（FR-PWA-04、04 §5）。纯函数：输入为 UA 与媒体查询结果，不直接读取 navigator / window。
import { pickBanner } from './banners.js';

export const INSTALL_REPROMPT_DAYS = 7;

/**
 * @param {{userAgent: string, standalone: boolean, navigatorStandalone?: boolean}} input
 *   standalone：matchMedia('(display-mode: standalone)') 的结果；navigatorStandalone：iOS 的 navigator.standalone
 * @returns {{wechat: boolean, installed: boolean}}
 */
export function detectEnv({ userAgent = '', standalone = false, navigatorStandalone = false }) {
  return {
    // 微信内置浏览器：MicroMessenger 标识（05 §8、FR-PWA-04）
    wechat: /MicroMessenger/i.test(userAgent),
    installed: standalone === true || navigatorStandalone === true,
  };
}

/**
 * 按环境选出唯一一条横幅（05 §8）。优先级规则只在 core/banners.js 的 pickBanner 中定义，这里不重复。
 * 微信横幅不可关闭（05 §8）。
 * @param {{wechat, updateReady, backupDue, installPrompt, installed?, installDismissedAt?, now}} s
 */
export function bannerFor(s) {
  // 已安装到桌面时，安装引导不再出现（FR-PWA-04）
  const installPrompt = s.installPrompt && s.installed !== true;
  const choice = pickBanner({ ...s, installPrompt });
  if (!choice) return null;
  return { ...choice, dismissible: choice.kind !== 'wechat' };
}
