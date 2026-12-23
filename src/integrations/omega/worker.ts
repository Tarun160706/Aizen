import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CommandSubagentRunner, LocalSandbox, SubagentSupervisor } from '@future-agi/omega-core';

const script = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './inspect-worker.ts' : './inspect-worker.js', import.meta.url));
const maxOutputBytes = 4096;
let busy = false;

interface WorkerOptions {
  operation?: 'inspect' | 'wait' | 'invalid' | 'overflow';
  timeoutMs?: number;
  signal?: AbortSignal;
  onStart?: (pid: number) => void;
}

function parseOutput(text: string) {
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && 'bytes' in value && typeof value.bytes === 'number' &&
      Number.isSafeInteger(value.bytes) && value.bytes >= 0 && value.bytes <= 65536 &&
      'cwd' in value && typeof value.cwd === 'string' && 'environment' in value &&
      Array.isArray(value.environment) && value.environment.every(key => typeof key === 'string')) {
      return { bytes: value.bytes, cwd: value.cwd, environment: value.environment as string[] };
    }
  } catch { /* Invalid JSON is a protocol failure, not a successful command. */ }
  return undefined;
}

/** Only for a caller-owned, isolated fixture directory; not an OS security boundary. */
export async function runWorker(root: string, options: WorkerOptions = {}) {
  const { operation = 'inspect', timeoutMs = 3000, signal } = options;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 5000) throw new RangeError('Invalid worker timeout');
  if (busy) throw new Error('Worker already active');
  const sandbox = new LocalSandbox({
    mode: 'local', root, commandAllowlist: [process.execPath], inheritEnv: false,
    // libuv supplies missing Windows identity variables even with inheritEnv off.
    env: {
      PATH: dirname(process.execPath), HOME: '', HOMEDRIVE: '', HOMEPATH: '',
      LOGONSERVER: '', SYSTEMDRIVE: '', USERDOMAIN: '', USERNAME: '', USERPROFILE: '',
    },
    maxOutputBytes, timeoutMs,
  });
  const supervisor = new SubagentSupervisor({ runner: new CommandSubagentRunner(), maxConcurrent: 1 });
  busy = true;
  try {
    let outputBytes = 0;
    let ready = '';
    const session = await supervisor.start({
      sandbox, task: 'Inspect local fixture', stdin: JSON.stringify({ operation }),
      profile: { id: 'fixture', name: 'Fixture inspector', runtime: 'custom', command: process.execPath, args: [script], cwd: '.', timeoutMs },
      ...(signal && { signal }),
      onStdoutChunk(chunk) { outputBytes += Buffer.byteLength(chunk); },
      onStderrChunk(chunk) {
        if (ready.includes('\n') || ready.length > 16) return;
        ready += chunk;
        const match = /^(\d+)\n/.exec(ready);
        if (match) options.onStart?.(Number(match[1]));
      },
    });
    const completed = await supervisor.wait(session.id);
    if (completed.status !== 'succeeded') return { status: completed.status };
    if (outputBytes > maxOutputBytes) return { status: 'output_limit' as const };
    const output = parseOutput(completed.result?.stdout ?? '');
    return output ? { status: 'succeeded' as const, output } : { status: 'invalid_output' as const };
  } finally {
    busy = false;
    supervisor.dispose();
    await sandbox.dispose();
  }
}
