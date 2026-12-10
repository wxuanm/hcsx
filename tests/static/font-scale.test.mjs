import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { read, tavr, toPosix } from '../lib/files.mjs';

// 字号规范（05 §1、§2、§6）：组件字号一律用 rem，随根字号（html 的 font-size）按档位缩放。
// 允许使用 px 的仅有：根字号本身（:root、:root[data-font]）、底部导航（固定 20px）、打印根字号（固定 20px）。
const file = join(tavr, 'css', 'base.css');
const css = read(file).replace(/\/\*[\s\S]*?\*\//g, ''); // 去掉注释，避免注释中的数字干扰

const ALLOWED_PX_SELECTORS = [
  /^:root$/,
  /^:root\[data-font="(normal|xlarge)"\]$/,
  /^\.bottom-nav a$/,
  /^html$/,
];

test('T-UI-FONT-01 base.css 中组件 font-size 使用 rem；px 仅用于根字号、底部导航与打印根字号', () => {
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const offenders = [];
  for (const [, rawSel, body] of blocks) {
    const sel = rawSel.trim().replace(/^@media[^{]*/, '').trim();
    for (const [, v] of body.matchAll(/font-size\s*:\s*([^;]+);/g)) {
      if (!/px\s*(!important)?$/.test(v.trim())) continue;
      if (ALLOWED_PX_SELECTORS.some((re) => re.test(sel))) continue;
      offenders.push(`${sel} { font-size: ${v.trim()} }`);
    }
  }
  assert.deepEqual(offenders, [], `${toPosix(file)} 中以下选择器应改用 rem`);
});
