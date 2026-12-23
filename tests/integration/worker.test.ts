import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { runWorker } from '../../src/integrations/omega/worker.ts';

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'aizen-worker-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function checkedRun(root: string, options: Parameters<typeof runWorker>[1] = {}) {
  let pid: number | undefined;
  const result = await runWorker(root, { ...options, onStart(id) {
    pid = id;
    options.onStart?.(id);
  } });
  const childPid = pid;
  assert.ok(childPid, `Worker did not start: ${result.status}`);
  assert.throws(() => process.kill(childPid, 0), { code: 'ESRCH' });
  return result;
}

test('structured inspection succeeds in isolated cwd with restricted environment', async t => {
  const root = await fixture(t);
  await writeFile(join(root, 'input.txt'), 'é');
  const previous = process.env.AIZEN_WORKER_SENTINEL;
  process.env.AIZEN_WORKER_SENTINEL = 'not-for-worker';
  t.after(() => {
    if (previous === undefined) delete process.env.AIZEN_WORKER_SENTINEL;
    else process.env.AIZEN_WORKER_SENTINEL = previous;
  });
  const result = await checkedRun(root);
  assert.equal(result.status, 'succeeded');
  assert.equal(result.output.bytes, 2);
  assert.equal(result.output.cwd, root);
  const names = result.output.environment;
  assert.deepEqual(names, names.toSorted((a, b) => a.localeCompare(b, 'en-US', { caseFirst: 'lower' })));
  const allowed = ['PATH', 'TMPDIR', 'TMP', 'TEMP', 'SYSTEMROOT', 'WINDIR', 'OMEGA_SUBAGENT_DEPTH', '_OMEGA_SBX_REAP_ID'];
  assert.deepEqual(result.output.environment.filter(key => !allowed.includes(key.toUpperCase())), []);
});

test('missing fixture fails', async t => {
  assert.equal((await checkedRun(await fixture(t))).status, 'failed');
});

test('timeout reaps the live worker', async t => {
  assert.equal((await checkedRun(await fixture(t), { operation: 'wait', timeoutMs: 1000 })).status, 'timed_out');
});

test('cancellation reaps the live worker', async t => {
  const controller = new AbortController();
  const result = await checkedRun(await fixture(t), {
    operation: 'wait', signal: controller.signal, onStart: () => controller.abort(),
  });
  assert.equal(result.status, 'cancelled');
});

for (const [operation, status] of [['invalid', 'invalid_output'], ['overflow', 'output_limit']] as const) {
  test(`rejects ${operation} response`, async t => {
    assert.equal((await checkedRun(await fixture(t), { operation })).status, status);
  });
}
