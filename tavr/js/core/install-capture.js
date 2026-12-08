// 安装事件的早期捕获（FR-PWA-04）。纯状态，不碰 DOM / window。
// 移动端浏览器可能在页面模块加载之前派发 beforeinstallprompt；事件若没有被保存，就永远不会再来。
// 由 tavr/js/install-early.js（经典脚本，先于模块执行）把事件交给这里保存，横幅模块稍后取用。

export function createInstallCapture() {
  let latest = null;
  const subs = new Set();
  return {
    /** 保存最近一次事件，并通知订阅者 */
    capture(event) {
      latest = event;
      for (const fn of subs) fn(event);
    },
    /** 取走待用事件（只取一次） */
    take() {
      const e = latest;
      latest = null;
      return e;
    },
    /** 订阅后续事件；若已有保存的事件，立即回调一次。返回取消订阅的函数。 */
    subscribe(fn) {
      subs.add(fn);
      if (latest) fn(latest);
      return () => subs.delete(fn);
    },
  };
}
