// 首页横幅（05 §8）。同时最多 1 条；优先级由 core/banners.js 决定。
// 更新提示：检测到 waiting 的 Service Worker 时显示"有更新，点击刷新"，不自动刷新（FR-PWA-05）。
import { pickBanner, backupReminder } from '../core/banners.js';
import { createInstallCapture } from '../core/install-capture.js';

const TEXT = {
  wechat: '请点右上角 ··· → 在浏览器打开，以便正常使用本应用。',
  update: '有更新，点击刷新。',
  backup: '距上次备份已超过 7 天，建议导出一次加密备份。',
  install: '可以安装到桌面：菜单 → 安装应用（或添加到主屏幕）。',
};

/**
 * @param {object} deps
 * @param {HTMLElement} deps.root         #banner
 * @param {() => Promise<object[]>} deps.records   listAll
 * @param {() => Promise<object>} deps.meta        { get(key) }
 * @param {() => Date} [deps.now]
 * @param {() => Promise<ServiceWorkerRegistration|null>} [deps.getRegistration]
 * @param {(page: string) => void} deps.goto       跳转到设置页（备份）
 */
/** 只读查看是否有待用的安装事件：订阅一次（已有事件则同步回调），随即退订，不取走事件 */
function peekPrompt(capture) {
  let got = null;
  const off = capture.subscribe((e) => {
    got = e;
  });
  off();
  return got;
}

export function bindBanners({ root, records, meta, now = () => new Date(), getRegistration, goto }) {
  let waitingWorker = null;
  // 安装事件由早期脚本（js/install-early.js）捕获并交给这里接管，早期事件不会丢失（移动端）。
  const capture = createInstallCapture();
  const early = window.__tavrInstall;
  if (early && typeof early.adopt === 'function') {
    early.adopt(capture);
  } else {
    // 回退：早期脚本未加载时，由本模块直接监听（否则安装能力依赖单一脚本）
    window.__tavrInstall = { capture: (e) => capture.capture(e), adopt: () => {} };
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      capture.capture(e);
    });
  }
  // 有待用事件（包括早期事件与之后到达的事件）时刷新横幅
  capture.subscribe(() => refresh());

  const env = {
    wechat: () => /MicroMessenger/i.test(navigator.userAgent),
    standalone: () =>
      window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true,
  };

  async function computeKind() {
    const all = await records.listAll();
    const lastBackupAt = (await meta.get('lastBackupAt')) ?? null;
    const snoozedOn = (await meta.get('backupReminderSnoozedOn')) ?? null;
    const changed = (await meta.get('recordsChangedSinceBackup')) === true;
    const backup = backupReminder({ records: all, lastBackupAt, snoozedOn, recordsChangedSinceBackup: changed, now: now() });
    const installDismissedAt = (await meta.get('installPromptDismissedAt')) ?? null;
    const choice = pickBanner({
      wechat: env.wechat(),
      updateReady: waitingWorker !== null,
      backupDue: backup.show,
      installPrompt: !env.standalone() && installDismissedAt === null,
      installDismissedAt,
      now: now(),
    });
    return choice;
  }

  async function refresh() {
    const choice = await computeKind();
    if (!choice) {
      root.hidden = true;
      root.replaceChildren();
      return;
    }
    root.replaceChildren();
    const text = document.createElement('p');
    text.className = 'banner-text';
    text.textContent = TEXT[choice.kind];
    root.append(text);

    const actions = document.createElement('div');
    actions.className = 'banner-actions';
    if (choice.kind === 'update') {
      actions.append(button('刷新', () => waitingWorker?.postMessage({ type: 'SKIP_WAITING' })));
    } else if (choice.kind === 'backup') {
      actions.append(button('去备份', () => goto('settings')), button('稍后提醒', snoozeBackup, 'secondary'));
    } else if (choice.kind === 'install') {
      if (peekPrompt(capture)) actions.append(button('安装', triggerInstall));
      actions.append(button('关闭', dismissInstall, 'secondary'));
    }
    if (actions.childNodes.length > 0) root.append(actions);
    root.hidden = false;
  }

  function button(label, onClick, cls = 'primary') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `${cls} small`;
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  async function snoozeBackup() {
    const today = new Date(now());
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await meta.set('backupReminderSnoozedOn', key);
    refresh();
  }

  async function dismissInstall() {
    await meta.set('installPromptDismissedAt', now().toISOString());
    refresh();
  }

  // 点"安装"只调起浏览器的安装对话框，不记为"关闭"（FR-PWA-04 只规定关闭后 7 天再提示）。
  // 安装结果由 appinstalled 事件与 standalone 判定决定，见下方。
  async function triggerInstall() {
    const p = capture.take();
    if (!p) return;
    try {
      await p.prompt();
    } catch {
      // 用户或浏览器取消：不写入任何记录，下次仍可提示
    }
    refresh();
  }

  // 安装成功：浏览器会派发 appinstalled。这里只刷新横幅；不写入"关闭"标记，
  // 以免卸载后提示被永久压制（卸载后 standalone 为假，只要用户没主动关闭，提示应重新出现）。
  window.addEventListener('appinstalled', () => {
    capture.take();
    refresh();
  });

  // 注册监听：检测 waiting 的新版本（不自动 skipWaiting）
  async function watchUpdates() {
    if (!('serviceWorker' in navigator)) return;
    const reg = await (getRegistration ? getRegistration() : navigator.serviceWorker.getRegistration());
    if (!reg) return;
    if (reg.waiting) {
      waitingWorker = reg.waiting;
      refresh();
    }
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) {
          waitingWorker = reg.waiting;
          refresh();
        }
      });
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      location.reload();
    });
  }

  watchUpdates();
  return { refresh };
}
