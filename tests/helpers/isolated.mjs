import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Runs `script` (CommonJS text) in its own Node process with a hard time limit, for code that
 * may hang or exhaust the memory: the test runner itself must never be the one that freezes.
 * The constant `REPO` (the repository folder) is defined for it. Returns { timedOut, status, out, err }.
 */
export function runIsolated(script, { timeout = 10000, nodeArgs = [] } = {}) {
  const repo = fileURLToPath(new URL('../../', import.meta.url));
  const source = `const REPO = ${JSON.stringify(repo)};\n${script}`;
  const r = spawnSync(process.execPath, [...nodeArgs, '-e', source], { timeout, encoding: 'utf8', windowsHide: true });
  return { timedOut: Boolean(r.error && r.error.code === 'ETIMEDOUT'), status: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
