import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { walk, read, root, tavr, toPosix } from '../lib/files.mjs';

test('T-PRIV-01 tavr/ 源码无外部 URL；除 sw.js 外不出现网络 API', () => {
  const problems = [];
  for (const f of walk(tavr)) {
    const text = read(f);
    const name = toPosix(f);
    if (/https?:\/\//i.test(text)) problems.push(`${name}: 含外部 URL`);
    if (!name.endsWith('sw.js')) {
      for (const api of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource']) {
        if (text.includes(api)) problems.push(`${name}: 含 ${api}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('T-PRIV-02 _headers 中 /tavr/* 的 CSP 含 default-src/connect-src self，且不含 unsafe-*', () => {
  const headers = read(join(root, '_headers'));
  const block = headers.split(/\n(?=\S)/).find((b) => b.startsWith('/tavr/*'));
  assert.ok(block, '缺少 /tavr/* 块');
  const csp = block.split('\n').find((l) => l.includes('Content-Security-Policy'));
  assert.ok(csp, '缺少 CSP');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /connect-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
});

test('T-PRIV-03 tavr/ 下 HTML 无内联 <script> 代码与 on* 事件属性', () => {
  for (const f of walk(tavr).filter((p) => p.endsWith('.html'))) {
    const html = read(f);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i, `${toPosix(f)} 含内联脚本`);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${toPosix(f)} 含 on* 属性`);
  }
});

test('T-UI-XSS-01 tavr/js/ui/ 不使用 innerHTML / outerHTML / insertAdjacentHTML / document.write', () => {
  const bad = /innerHTML|outerHTML|insertAdjacentHTML|document\.write/;
  for (const f of walk(join(tavr, 'js', 'ui'))) {
    assert.doesNotMatch(read(f), bad, `${toPosix(f)} 使用了禁止的 API`);
  }
});
