/**
 * ShadowBench Smoke Benchmark (10-case Playwright + Collector subset under 60s)
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '../..');
const runnerPath = resolve(__dirname, 'src/run-bench.ts');

const res = spawnSync(
  process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
  ['exec', 'tsx', runnerPath, '--smoke'],
  {
    cwd: rootDir,
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      ...(!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('D:\\ms-playwright')
        ? { PLAYWRIGHT_BROWSERS_PATH: 'D:\\ms-playwright' }
        : {}),
    },
  },
);

process.exit(res.status ?? 1);
