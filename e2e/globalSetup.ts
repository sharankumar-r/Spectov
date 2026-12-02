import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';

const PIDS_FILE = resolve(process.cwd(), '.e2e-pids.json');

async function waitForUrl(url: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timeout waiting for ${url} after ${timeoutMs}ms`);
}

export default async function globalSetup() {
  console.log('[e2e/globalSetup] Starting Mock Collector (port 4400) and Demo App (port 3000)...');


  const isWindows = process.platform === 'win32';
  const pnpmCmd = isWindows ? 'pnpm.cmd' : 'pnpm';

  // 1. Spawn Mock Collector
  const collectorProcess: ChildProcess = spawn(
    pnpmCmd,
    ['--filter', '@shadowgate/collector', 'start'],
    {
      stdio: 'pipe',
      shell: true,
      env: { ...process.env, PORT: '4400' },
    },
  );

  // 2. Spawn CareNow Demo App
  const carenowProcess: ChildProcess = spawn(pnpmCmd, ['--filter', '@shadowgate/carenow', 'dev'], {
    stdio: 'pipe',
    shell: true,
    env: { ...process.env },
  });

  // 3. Spawn ShadowGate Console
  const consoleProcess: ChildProcess = spawn(pnpmCmd, ['--filter', '@shadowgate/console', 'dev'], {
    stdio: 'pipe',
    shell: true,
    env: { ...process.env },
  });

  const pids = {
    collectorPid: collectorProcess.pid,
    carenowPid: carenowProcess.pid,
    consolePid: consoleProcess.pid,
  };
  writeFileSync(PIDS_FILE, JSON.stringify(pids), 'utf-8');

  // Wait for servers to be healthy
  await Promise.all([
    waitForUrl('http://127.0.0.1:4400/__health'),
    waitForUrl('http://127.0.0.1:3000/blank.html'),
    waitForUrl('http://127.0.0.1:3001/'),
  ]);

  console.log('[e2e/globalSetup] Both servers started and ready.');
}
