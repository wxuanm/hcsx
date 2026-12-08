import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstallCapture } from '../../tavr/js/core/install-capture.js';

test('早期捕获：事件先于消费者到达时仍被保留（移动端可能在启动早期派发）', () => {
  const c = createInstallCapture();
  c.capture({ id: 'e1' });
  assert.deepEqual(c.take(), { id: 'e1' });
});

test('取走后清空：同一事件不会被重复使用', () => {
  const c = createInstallCapture();
  c.capture({ id: 'e1' });
  c.take();
  assert.equal(c.take(), null);
});

test('只保留最近一次事件（浏览器可能多次派发）', () => {
  const c = createInstallCapture();
  c.capture({ id: 'old' });
  c.capture({ id: 'new' });
  assert.deepEqual(c.take(), { id: 'new' });
});

test('订阅：已有事件时立即回调；之后到达的事件也回调', () => {
  const c = createInstallCapture();
  const seen = [];
  c.capture({ id: 'early' });
  c.subscribe((e) => seen.push(e.id));
  c.capture({ id: 'late' });
  assert.deepEqual(seen, ['early', 'late']);
});

test('取消订阅后不再回调', () => {
  const c = createInstallCapture();
  const seen = [];
  const off = c.subscribe((e) => seen.push(e.id));
  off();
  c.capture({ id: 'x' });
  assert.deepEqual(seen, []);
});

test('peek 语义：订阅后立即退订，不取走事件（渲染时只读判断是否可安装）', () => {
  const c = createInstallCapture();
  c.capture({ id: 'p' });
  let got = null;
  const off = c.subscribe((e) => { got = e; });
  off();
  assert.deepEqual(got, { id: 'p' }, '同步回调拿到了事件');
  assert.deepEqual(c.take(), { id: 'p' }, '事件仍在，未被取走');
});

test('peek 语义：没有事件时 peek 为 null', () => {
  const c = createInstallCapture();
  let got = 'unset';
  const off = c.subscribe((e) => { got = e; });
  off();
  assert.equal(got, 'unset', '没有事件时不回调');
});
