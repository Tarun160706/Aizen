import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CommandSubagentRunner, LocalSandbox, SubagentSupervisor } from '@future-agi/omega-core';
import { resolveExecutable } from '../../cli/executables.ts';
import type { Model, Request } from '../../agents/reasoning.ts';

function environment(command: string) {
  const env: Record<string, string> = { PATH: dirname(command) };
  for (const key of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','SystemRoot','TEMP','TMP','TIRION_HOME']) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
}

export class ProviderFailure extends Error {
  readonly reason: string;
  constructor(reason: 'RATE_LIMITED' | 'AUTH_REQUIRED' | 'WORKER_TIMEOUT' | 'WORKER_FAILED' |
    'INVALID_RESULT' | 'SCHEMA_REJECTED' | 'OUTPUT_LIMIT' | 'NESTED_SESSION' | 'TIRION_NOT_FOUND' | 'INCOMPLETE') {
    super(reason);
    this.reason = reason;
  }
}

export function subscriptionVisible(report: unknown) {
  const rows = (report as { data?: { statuses?: unknown } } | null)?.data?.statuses;
  return Array.isArray(rows) && rows.some(row => row?.status === 'ok' &&
    (row.profile === 'chatgpt' || row.provider === 'chatgpt' ||
      (['openai-codex','openai_codex'].includes(row.provider) && (row.oauth_configured || row.file_backed))));
}

// Credential metadata is diagnostic only; the default route must answer the structured probe.
function subscription(command: string, cwd: string) {
  const result = spawnSync(command, ['auth', 'status', 'chatgpt', '--json'], { cwd, shell: false, windowsHide: true,
    env: environment(command), input: '\n', timeout: 20000, killSignal: 'SIGKILL', maxBuffer: 512 * 1024, encoding: 'utf8' });
  if (result.error && 'code' in result.error && result.error.code === 'ETIMEDOUT') return 'AUTH_STATUS_TIMEOUT';
  if (!result.stdout?.trim()) return 'AUTH_STATUS_FAILED';
  return subscriptionVisible(JSON.parse(result.stdout)) ? 'PROFILE_VISIBLE_NOT_PROBED' : 'PROFILE_NOT_VISIBLE';
}

export function readiness() {
  const command = resolveExecutable('tirion');
  if (!command) return 'TIRION_NOT_FOUND';
  const cwd = mkdtempSync(join(tmpdir(), 'aizen-auth-'));
  try {
    return subscription(command, cwd);
  } catch { return 'AUTH_STATUS_INVALID'; }
  finally { rmSync(cwd, { recursive: true, force: true }); }
}

export function argumentsFor(request: Request, _profile?: string) {
  return ['--prompt', '-', '--in-process', '--ephemeral',
    '--access', 'manual', '--prompt-permission-mode', 'fail-on-ask', '--deny-tool', '*', '--no-subagents',
    '--no-memory-auto-save', '--max-model-requests', '1', '--max-output-tokens', '3000', '--timeout', '90',
    '--format', 'result-json', '--output-schema', JSON.stringify(request.schema), '--output-schema-retries', '0'];
}

export function decodeResult(text: string) {
  let result;
  try { result = JSON.parse(text.trim()); } catch { throw new ProviderFailure('INVALID_RESULT'); }
  if (result?.structured_output_error) throw new ProviderFailure('SCHEMA_REJECTED');
  if (result?.schema_version !== 1 || result.exit_code !== 0 || result.outcome?.status !== 'completed' ||
    !result.structured_output || result.incomplete?.reason) throw new ProviderFailure('INCOMPLETE');
  const usage: Record<string, number> = {};
  for (const key of ['model_steps','input_tokens','output_tokens']) {
    const count = result[key] ?? result.usage?.[key];
    if (Number.isSafeInteger(count) && count >= 0) usage[key] = count;
  }
  return { output: result.structured_output as unknown, usage };
}

export function classifyFailure(text: string) {
  if (/rate[_ -]?limit|\b429\b|quota|usage limit|too many requests/i.test(text)) return new ProviderFailure('RATE_LIMITED');
  if (/not authenticated|sign[- ]?in|unauthorized|\b401\b|oauth|login required/i.test(text)) return new ProviderFailure('AUTH_REQUIRED');
  if (/timed?[_ -]?out/i.test(text)) return new ProviderFailure('WORKER_TIMEOUT');
  if (/schema[_ -]?(validation|error|failed)|structured_output_error"\s*:\s*"/i.test(text)) return new ProviderFailure('SCHEMA_REJECTED');
  return new ProviderFailure('WORKER_FAILED');
}

export const tirion: Model = async request => {
  const command = resolveExecutable('tirion');
  if (!command) throw new ProviderFailure('TIRION_NOT_FOUND');
  if (process.env.TIRION_SANDBOX || process.env.OMEGA_SUBAGENT_DEPTH) throw new ProviderFailure('NESTED_SESSION');
  const root = mkdtempSync(join(tmpdir(), 'aizen-reasoning-'));
  try {
    const timeoutMs = 100_000;
    const maxOutputBytes = 128 * 1024;
    const sandbox = new LocalSandbox({ root, mode: 'local', commandAllowlist: [command], inheritEnv: false,
      env: environment(command), timeoutMs, maxOutputBytes });
    const supervisor = new SubagentSupervisor({ runner: new CommandSubagentRunner(), maxConcurrent: 1 });
    try {
      let stdout = '';
      let diagnostic = '';
      const session = await supervisor.start({ sandbox, task: `AIZEN ${request.stage}`, stdin: `${request.prompt}\n`,
        traceValueFree: true, previewChars: 1,
        profile: { id: 'reasoner', name: 'Read-only Tirion', runtime: 'custom', command,
          args: argumentsFor(request), cwd: '.', timeoutMs },
        onStderrChunk(chunk) { diagnostic = (diagnostic + chunk).slice(-4096); },
        onStdoutChunk(chunk) {
          if (stdout.length <= maxOutputBytes) stdout += chunk;
        },
      });
      const result = await supervisor.wait(session.id);
      if (result.status === 'timed_out') throw new ProviderFailure('WORKER_TIMEOUT');
      if (Buffer.byteLength(stdout) > maxOutputBytes) throw new ProviderFailure('OUTPUT_LIMIT');
      if (result.status !== 'succeeded') throw classifyFailure(diagnostic + stdout);
      return decodeResult(stdout);
    } finally {
      supervisor.dispose();
      await sandbox.dispose();
    }
  } catch (error) { throw error instanceof ProviderFailure ? error : new ProviderFailure('WORKER_FAILED'); }
  finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
};
