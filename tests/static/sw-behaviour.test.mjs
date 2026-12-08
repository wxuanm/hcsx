// T-PWA-03 行为测试：在模拟的 ServiceWorker 全局中加载 tavr/sw.js，驱动 fetch 事件，
// 断言只有"同源、/tavr/ 路径、GET"的请求会被 respondWith 接管（SEC-10）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../lib/files.mjs';

const SW_SRC = readFileSync(join(root, 'tavr', 'sw.js'), 'utf8');

function loadSw() {
  const listeners = {};
  const self = {
    location: { origin: 'https://hcsx.pages.dev' },
    addEventListener(type, fn) {
      (listeners[type] ??= []).push(fn);
    },
    skipWaiting() {},
  };
  const caches = { match: async () => undefined, open: async () => ({ addAll: async () => {} }), keys: async () => [], delete: async () => true };
  const fn = new Function('self', 'caches', 'fetch', 'URL', SW_SRC);
  fn(self, caches, async () => new Response('net'), URL);
  return listeners;
}

function fetchEvent(method, url) {
  let intercepted = false;
  return {
    evt: {
      request: { method, url },
      respondWith() {
        intercepted = true;
      },
    },
    intercepted: () => intercepted,
  };
}

const run = (listeners, method, url) => {
  const f = fetchEvent(method, url);
  for (const fn of listeners.fetch) fn(f.evt);
  return f.intercepted();
};

test('T-PWA-03 同源 /tavr/ 下的 GET 会被接管', () => {
  const l = loadSw();
  assert.equal(run(l, 'GET', 'https://hcsx.pages.dev/tavr/js/app.js'), true);
  assert.equal(run(l, 'GET', 'https://hcsx.pages.dev/tavr/'), true);
});

test('T-PWA-03 非 GET（POST 等）不接管', () => {
  const l = loadSw();
  assert.equal(run(l, 'POST', 'https://hcsx.pages.dev/tavr/x'), false);
});

test('T-PWA-03 跨域请求不接管（SEC-10）', () => {
  const l = loadSw();
  assert.equal(run(l, 'GET', 'https://example.com/tavr/app.js'), false);
});

test('T-PWA-03 同源但不在 /tavr/ 下的请求不接管（不缓存其他应用）', () => {
  const l = loadSw();
  assert.equal(run(l, 'GET', 'https://hcsx.pages.dev/other/app.js'), false);
  assert.equal(run(l, 'GET', 'https://hcsx.pages.dev/'), false);
});

test('T-PWA-03 不以 /tavr/ 作为子串误判（例如 /tavrx/ 不接管）', () => {
  const l = loadSw();
  assert.equal(run(l, 'GET', 'https://hcsx.pages.dev/tavrx/app.js'), false);
});
