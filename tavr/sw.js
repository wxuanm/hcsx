// Service Worker（04 §5）：预缓存全部应用文件；只处理同源 /tavr/ 下的 GET 请求（SEC-10）。
// 版本号与 version.js 一致（T-PWA-02）；修改版本时两处都要改。
const VERSION = '0.8.5';
const CACHE = `tavr-v${VERSION}`;

// 应用文件清单（手工维护；T-PWA-01 会与 tavr/ 目录比对）
const PRECACHE = [
  './',
  './js/core/install-capture.js',
  './js/install-early.js',
  './css/base.css',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './index.html',
  './js/app.js',
  './js/core/alerts.js',
  './js/core/backup.js',
  './js/core/banners.js',
  './js/core/chart.js',
  './js/core/dates.js',
  './js/core/entry.js',
  './js/core/env.js',
  './js/core/model.js',
  './js/core/onboarding.js',
  './js/core/settings.js',
  './js/core/settings-summary.js',
  './js/core/stats.js',
  './js/core/status.js',
  './js/core/thresholds.js',
  './js/router.js',
  './js/store/backup-export.js',
  './js/store/db.js',
  './js/store/import.js',
  './js/store/meta.js',
  './js/store/persist.js',
  './js/store/records.js',
  './js/store/settings.js',
  './js/ui/banners.js',
  './js/ui/edit.js',
  './js/ui/entry.js',
  './js/ui/import-page.js',
  './js/ui/onboarding.js',
  './js/ui/records-list.js',
  './js/ui/report.js',
  './js/ui/result.js',
  './js/ui/settings-page.js',
  './js/ui/settings.js',
  './js/ui/trend.js',
  './js/ui/urgent.js',
  './manifest.webmanifest',
  './version.js',
];

self.addEventListener('install', (event) => {
  // 不调用 skipWaiting：新版本进入 waiting，由页面提示用户点击"刷新"（FR-PWA-05）
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ),
  );
});

// 用户点击"刷新"后由页面发送，才让新版本接管（FR-PWA-05：不自动强制刷新）
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/tavr/')) return;
  event.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
