// 测试辅助：遍历目录（被 static 测试共用；不含测试用例，避免被 node --test 当作测试文件执行）
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const tavr = join(root, 'tavr');

export function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

export const read = (p) => readFileSync(p, 'utf8');

export const toPosix = (p) => relative(root, p).split('\\').join('/');
