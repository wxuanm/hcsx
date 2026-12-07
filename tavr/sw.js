// Service Worker（04 §5）：预缓存全部应用文件；只处理同源 /tavr/ 下的 GET 请求（SEC-10）。
// 版本号与 version.js 一致（T-PWA-02）；修改版本时两处都要改。
const VERSION = '0.2.0';
const CACHE = `tavr-v${VERSION}`;

// 应用文件清单（手工维护；T-PWA-01 会与 tavr/ 目录比对）
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './version.js',
  './css/base.css',
  './js/app.js',
  './js/router.js',
  './js/core/alerts.js',
  './js/core/dates.js',
  './js/core/entry.js',
  './js/core/model.js',
  './js/core/status.js',
  './js/core/thresholds.js',
  './js/store/db.js',
  './js/store/records.js',
  './js/ui/entry.js',
  './js/ui/records-list.js',
  './js/ui/result.js',
  './js/ui/urgent.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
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

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/tavr/')) return;
  event.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
