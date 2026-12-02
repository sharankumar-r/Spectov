import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const pnpmCmd = isWindows ? 'pnpm.cmd' : 'pnpm';

console.log(
  '[ShadowGate Dev] Starting Mock Collector (http://127.0.0.1:4400), CareNow Demo (http://127.0.0.1:3000) & ShadowGate Console (http://127.0.0.1:3001)...',
);

const collector = spawn(pnpmCmd, ['--filter', '@shadowgate/collector', 'start'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, PORT: '4400' },
});

const carenow = spawn(pnpmCmd, ['--filter', '@shadowgate/carenow', 'dev'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env },
});

const consoleApp = spawn(pnpmCmd, ['--filter', '@shadowgate/console', 'dev'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env },
});

function shutdown() {
  collector.kill();
  carenow.kill();
  consoleApp.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
