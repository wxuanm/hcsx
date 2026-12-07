import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, relative } from 'node:path';
import { walk, read, tavr } from '../lib/files.mjs';

const swText = read(join(tavr, 'sw.js'));

test('T-PWA-01 PRECACHE 与 tavr/ 应用文件一一对应（sw.js 自身除外）', () => {
  const block = swText.match(/const PRECACHE = \[([\s\S]*?)\];/);
  assert.ok(block, 'sw.js 缺少 PRECACHE 数组');
  const entries = [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1].replace(/^\.\//, ''));

  const appFiles = walk(tavr)
    .map((f) => relative(tavr, f).split('\\').join('/'))
    .filter((f) => f !== 'sw.js');

  for (const e of entries) {
    assert.ok(appFiles.includes(e) || e === '', `PRECACHE 中的 ${e} 不存在`);
  }
  for (const f of appFiles) {
    assert.ok(entries.includes(f), `应用文件 ${f} 未在 PRECACHE 中`);
  }
});

test('T-PWA-02 version.js 与 sw.js 版本号一致', () => {
  const v1 = read(join(tavr, 'version.js')).match(/VERSION = '([^']+)'/);
  const v2 = swText.match(/const VERSION = '([^']+)'/);
  assert.ok(v1 && v2, '缺少版本号声明');
  assert.equal(v1[1], v2[1]);
});

test('T-PWA-03 fetch 处理只响应同源、/tavr/ 路径下的 GET 请求', () => {
  assert.match(swText, /req\.method !== 'GET'/);
  assert.match(swText, /url\.origin !== self\.location\.origin/);
  assert.match(swText, /url\.pathname\.startsWith\('\/tavr\/'\)/);
});

test('T-PWA-04 manifest：start_url/scope 为 /tavr/，standalone，含 192 与 512 图标', () => {
  const m = JSON.parse(read(join(tavr, 'manifest.webmanifest')));
  assert.equal(m.start_url, '/tavr/');
  assert.equal(m.scope, '/tavr/');
  assert.equal(m.display, 'standalone');
  const sizes = m.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192'));
  assert.ok(sizes.includes('512x512'));
});
