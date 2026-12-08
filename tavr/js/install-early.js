// 安装事件早期捕获（FR-PWA-04）。经典脚本（非 module），放在 <head>，先于 app.js 执行，
// 以便在浏览器派发 beforeinstallprompt 时已经有监听器。逻辑在 core/install-capture.js。
//
// 约定：这里先用一个最小占位保存事件；模块（banners）启动后调用 adopt(realCapture)，
// 占位中已保存的事件会被转交给真正的捕获器，之后的事件直接进入真正的捕获器。
(function () {
  var pending = null;
  var target = null;
  window.__tavrInstall = {
    capture: function (e) {
      if (target) target.capture(e);
      else pending = e;
    },
    adopt: function (real) {
      target = real;
      if (pending) {
        real.capture(pending);
        pending = null;
      }
    },
  };
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    window.__tavrInstall.capture(e);
  });
  window.addEventListener('appinstalled', function () {
    window.__tavrInstall.capture(null);
  });
})();
