import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createInterface } from 'node:readline/promises';
import { databasePath, openRun } from '../persistence/run.ts';
import { hash, now } from '../persistence/ledger.ts';

function launch(root: string, args: string[]) {
  const child = fork(new URL(import.meta.url.endsWith('.ts') ? './fixture-child.ts' : './fixture-child.js', import.meta.url), args, {
    cwd: root, execArgv: [], env: { SystemRoot: process.env.SystemRoot }, silent: false,
  });
  const exit = once(child, 'exit');
  const timeout = setTimeout(() => child.kill('SIGKILL'), 150_000);
  child.once('close', () => clearTimeout(timeout));
  return { child, exit };
}

async function interrupt(root: string, mode: 'before' | 'after', manual: boolean) {
  const { child, exit } = launch(root, [mode]);
  try {
    const message = await Promise.race([once(child, 'message'), exit]);
    assert.equal(message[0], 'investigator-ready', 'Child exited before the test barrier');
    const dir = join(root, '.aizen');
    const ids = readdirSync(dir).filter(name => name.endsWith('.sqlite'));
    assert.equal(ids.length, 1);
    const id = ids[0]!.slice(0, -7);
    assert.throws(() => openRun(root, dir, id, true), /locked/);
    const db = new DatabaseSync(databasePath(dir, id));
    try {
      const checkpoint = db.prepare('SELECT payload FROM checkpoints ORDER BY seq DESC LIMIT 1').get();
      const saved = JSON.parse(String(checkpoint?.payload));
      assert.deepEqual(saved.nextNodeIds, ['investigator']);
      const operations = db.prepare('SELECT operationType,status FROM operations').all();
      const completed = operations.filter(r => r.status === 'COMPLETED').map(r => r.operationType);
      assert.ok(completed.includes('scout') && completed.includes('scout.artifact'));
      assert.ok(operations.some(r => r.operationType === 'investigator' && r.status === 'RUNNING'));
      const expected = mode === 'before' ? 'scout\n' : 'scout\ninvestigator\n';
      assert.equal(readFileSync(join(root, 'effects.txt'), 'utf8'), expected);
      if (manual) {
        const prompt = createInterface({ input: process.stdin, output: process.stdout });
        try { await prompt.question(`Test barrier: ${id} · child ${child.pid}. Enter to terminate this child only: `); }
        finally { prompt.close(); }
      }
      assert.ok(child.kill('SIGKILL'));
      const [code, signal] = await exit;
      assert.ok(signal === 'SIGKILL' || (typeof code === 'number' && code !== 0));
      const event = { runId: id, event: 'PROCESS_INTERRUPTION_OBSERVED', at: now(), pid: process.pid,
        childPid: child.pid, code, signal, checkpoint: saved.id, completed, interrupted: 'investigator', barrier: mode };
      db.prepare('INSERT INTO audit(payload) VALUES (?)').run(JSON.stringify(event));
      return { id, completed, checkpoint: saved.id, pid: child.pid };
    } finally { db.close(); }
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exit;
  }
}

export async function demonstration(base: string, mode: 'before' | 'after' = 'before', manual = false) {
  const dir = join(base, '.aizen');
  mkdirSync(dir, { recursive: true });
  const root = mkdtempSync(join(dir, 'trial-'));
  try {
    writeFileSync(join(root, 'sample.ts'), '// TODO fixture-only review\n');
    const before = await interrupt(root, mode, manual);
    const started = performance.now();
    const { child, exit } = launch(root, ['resume', before.id]);
    let reply: unknown;
    child.once('message', value => { reply = value; });
    const [code, signal] = await exit;
    const durationMs = performance.now() - started;
    assert.equal(signal, null);
    assert.equal(code, mode === 'before' ? 0 : 2, 'Fresh recovery process returned unexpected status');
    const db = new DatabaseSync(databasePath(join(root, '.aizen'), before.id), { readOnly: true });
    try {
      const events = db.prepare('SELECT payload FROM audit ORDER BY seq').all().map(row => JSON.parse(String(row.payload)));
      const operations = db.prepare('SELECT operationType,status,attempt FROM operations ORDER BY operationType').all();
      // Omega 1.9.0 deliberately leaves an interrupted repeatable slot unchanged on retry.
      const slots = db.prepare('SELECT payload_json FROM omega_durable_task_journal').all();
      const journal = Object.fromEntries(slots.map(row => {
        const slot = JSON.parse(String(row.payload_json));
        assert.equal(slot.taskId, before.id);
        return [slot.input.nodeId, slot.status];
      }));
      assert.equal(slots.length, 2);
      assert.deepEqual(journal, { scout: 'succeeded', investigator: 'started' });
      const effects = readFileSync(join(root, 'effects.txt'), 'utf8').trim().split('\n');
      const duplicates = effects.length - new Set(effects).size;
      assert.deepEqual(effects, ['scout', 'investigator']);
      assert.equal(operations.find(r => r.operationType === 'scout')?.attempt, 1);
      assert.equal(events.filter(e => e.event === 'STEP_STARTED' && e.stage === 'scout').length, 1);
      assert.ok(events.every(e => e.runId === before.id));
      const resumed = events.filter(e => e.pid === child.pid && e.event === 'STEP_STARTED').map(e => e.stage);
      const outcome = db.prepare('SELECT status FROM run').get()?.status;
      if (mode === 'before') {
        assert.equal(outcome, 'COMPLETED');
        assert.ok(events.some(e => e.event === 'CHECKPOINT_RESTORED' && e.checkpoint === before.checkpoint));
        assert.deepEqual(resumed, ['investigator']);
        assert.equal(operations.find(r => r.operationType === 'investigator')?.attempt, 2);
        assert.equal(operations.find(r => r.operationType === 'investigator.artifact')?.attempt, 1);
        assert.ok(operations.every(r => r.status === 'COMPLETED'));
        assert.ok(reply && typeof reply === 'object' && 'runId' in reply && reply.runId === before.id && 'summary' in reply);
        assert.deepEqual(reply.summary, { sources: 1, configurations: 0, candidates: 1, findings: [
          { category: 'maintenance', severity: 'low', evidence: { fileId: hash('sample.ts'), line: 1, marker: 'TODO' } }] });
      } else {
        assert.equal(outcome, 'RECONCILIATION_REQUIRED');
        assert.ok(operations.some(r => r.operationType === 'investigator.artifact' && r.status === outcome));
        assert.deepEqual(resumed, []);
      }
      const report = { runId: before.id, at: now(), event: 'TRIAL_VERIFIED', originalPid: before.pid,
        restartedPid: child.pid, completed: before.completed, interrupted: 'investigator', checkpoint: before.checkpoint,
        resumed, duplicates, effects, durationMs, outcome, operations, journal, recoveryExit: code };
      const output = join(base, 'runs', 'recovery');
      mkdirSync(output, { recursive: true });
      writeFileSync(join(output, `${before.id}.jsonl`), [...events, report].map(e => JSON.stringify(e)).join('\n') + '\n',
        { flag: 'wx', flush: true });
      return report;
    } finally { db.close(); }
  } finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
}
