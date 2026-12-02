import { readFileSync, existsSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { execSync } from 'node:child_process';

const PIDS_FILE = resolve(process.cwd(), '.e2e-pids.json');

function killPid(pid: number | undefined) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {
    // Already terminated
  }
}

export default async function globalTeardown() {
  console.log('[e2e/globalTeardown] Tearing down servers...');
  if (existsSync(PIDS_FILE)) {
    try {
      const pids = JSON.parse(readFileSync(PIDS_FILE, 'utf-8'));
      killPid(pids.collectorPid);
      killPid(pids.carenowPid);
      killPid(pids.consolePid);
      unlinkSync(PIDS_FILE);
    } catch {
      // ignore
    }
  }
  console.log('[e2e/globalTeardown] Done.');
}
