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

// Select only a named Codex OAuth profile. Never pass keys, credentials or a fallback API provider.
function subscription(command: string, cwd: string): string | undefined {
  const result = spawnSync(command, ['auth', 'status', '--json'], { cwd, shell: false, windowsHide: true,
    env: environment(command), timeout: 10000, maxBuffer: 512 * 1024, encoding: 'utf8' });
  if (result.status !== 0) return undefined;
  const statuses: unknown = JSON.parse(result.stdout).data?.statuses;
  if (!Array.isArray(statuses)) return undefined;
  const profiles = statuses.filter(row => row?.provider === 'openai-codex' && row.oauth_configured === true &&
    typeof row.profile === 'string' && /^[a-zA-Z0-9][\w.-]{0,63}$/.test(row.profile) &&
    !['error','not_configured','disabled'].includes(row.status));
  return profiles.length === 1 ? profiles[0].profile : undefined;
}

export function readiness() {
  const command = resolveExecutable('tirion');
  if (!command) return 'TIRION_NOT_FOUND';
  const cwd = mkdtempSync(join(tmpdir(), 'aizen-auth-'));
  try {
    return subscription(command, cwd) ? 'OAUTH_VISIBLE_NOT_PROBED' : 'MODEL_UNAVAILABLE';
  } catch { return 'MODEL_UNAVAILABLE'; }
  finally { rmSync(cwd, { recursive: true, force: true }); }
}

export function argumentsFor(request: Request, profile: string) {
  return ['--prompt', '-', '--in-process', '--ephemeral', '--mode', 'build', '--build-provider-profile', profile,
    '--access', 'manual', '--prompt-permission-mode', 'fail-on-ask', '--deny-tool', '*', '--no-subagents',
    '--no-memory-auto-save', '--max-model-requests', '1', '--max-output-tokens', '3000', '--timeout', '90',
    '--format', 'result-json', '--output-schema', JSON.stringify(request.schema), '--output-schema-retries', '0'];
}

export function decodeResult(text: string) {
  const result = JSON.parse(text);
  if (result?.schema_version !== 1 || result.exit_code !== 0 || result.outcome?.status !== 'completed' ||
    result.structured_output_error || !result.structured_output || result.incomplete) throw new Error('MODEL_UNAVAILABLE');
  const usage: Record<string, number> = {};
  for (const key of ['model_steps','input_tokens','output_tokens']) {
    const count = result[key] ?? result.usage?.[key];
    if (Number.isSafeInteger(count) && count >= 0) usage[key] = count;
  }
  return { output: result.structured_output as unknown, usage };
}

export const tirion: Model = async request => {
  const command = resolveExecutable('tirion');
  if (!command || process.env.TIRION_SANDBOX || process.env.OMEGA_SUBAGENT_DEPTH) throw new Error('MODEL_UNAVAILABLE');
  const root = mkdtempSync(join(tmpdir(), 'aizen-reasoning-'));
  try {
    const profile = subscription(command, root);
    if (!profile) throw new Error('MODEL_UNAVAILABLE');
    const timeoutMs = 100_000;
    const maxOutputBytes = 128 * 1024;
    const sandbox = new LocalSandbox({ root, mode: 'local', commandAllowlist: [command], inheritEnv: false,
      env: environment(command), timeoutMs, maxOutputBytes });
    const supervisor = new SubagentSupervisor({ runner: new CommandSubagentRunner(), maxConcurrent: 1 });
    try {
      let stdout = '';
      const session = await supervisor.start({ sandbox, task: `AIZEN ${request.stage}`, stdin: request.prompt,
        traceValueFree: true, previewChars: 1,
        profile: { id: 'reasoner', name: 'Read-only Tirion', runtime: 'custom', command,
          args: argumentsFor(request, profile), cwd: '.', timeoutMs },
        onStdoutChunk(chunk) {
          if (stdout.length <= maxOutputBytes) stdout += chunk;
        },
      });
      const result = await supervisor.wait(session.id);
      if (result.status !== 'succeeded' || Buffer.byteLength(stdout) > maxOutputBytes) throw new Error('MODEL_UNAVAILABLE');
      return decodeResult(stdout);
    } finally {
      supervisor.dispose();
      await sandbox.dispose();
    }
  } catch { throw new Error('MODEL_UNAVAILABLE'); }
  finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
};
