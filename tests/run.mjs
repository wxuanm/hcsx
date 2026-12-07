// 测试入口（07 §1、04 §7）：在子进程中设置 TZ，避免 npm 脚本的 `TZ=... cmd` 语法在 Windows 上不可用。
// 用法：node tests/run.mjs [default|utc|coverage]
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const mode = process.argv[2] ?? 'default';

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const allFiles = ['unit', 'store', 'static']
  .flatMap((d) => walk(join(root, 'tests', d)))
  .filter((f) => f.endsWith('.test.mjs'))
  .map((f) => relative(root, f));

// utc 模式只跑日期相关用例（07 §1：T-DATE-* 在 TZ=UTC 下另跑一次）
const files = mode === 'utc' ? allFiles.filter((f) => f.includes('dates')) : allFiles;
const tz = mode === 'utc' ? 'UTC' : 'Asia/Shanghai';

const args = ['--test'];
if (mode === 'coverage') {
  args.push('--experimental-test-coverage', '--test-coverage-include=tavr/js/core/**');
}

const result = spawnSync(process.execPath, [...args, ...files], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, TZ: tz },
});
process.exit(result.status ?? 1);
