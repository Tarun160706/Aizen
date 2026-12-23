import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import { SqliteOmegaDurableTaskJournalStore } from '@future-agi/omega-core';
import { fixture } from '../fixture.ts';
import { inspect } from '../../src/orchestration/inspection.ts';
import { demonstration } from '../../src/orchestration/demo.ts';
import { openRun, status } from '../../src/persistence/run.ts';
import { operate } from '../../src/persistence/ledger.ts';

test('journal reopens, stored result is reused, corrupt state and incompatible schemas fail closed', async t => {
  const { root, put } = fixture(t);
  put('a.ts', '// TODO hidden-canary');
  const run = await inspect(root);
  const store = await SqliteOmegaDurableTaskJournalStore.open(run.database);
  try {
    const records = await store.list();
    assert.equal(records.length, 2);
    assert.ok(records.every(r => r.taskId === run.runId && r.status === 'succeeded'));
  } finally { store.close(); }
  const dir = join(root, '.aizen');
  assert.equal(status(dir, run.runId).status, 'COMPLETED');
  const again = await inspect(root, dir, run.runId);
  assert.equal(again.reused, true);
  assert.deepEqual(again.summary, run.summary);
  assert.deepEqual(again.steps, []);
  assert.doesNotMatch(readFileSync(join(root, 'runs', `${run.runId}.recovery.jsonl`), 'utf8'), /hidden-canary|a\.ts/);
  assert.throws(() => status(dir, '../invalid'));
  const db = new DatabaseSync(run.database);
  try {
    db.exec("UPDATE checkpoints SET payload='{}'");
    await assert.rejects(inspect(root, dir, run.runId), /Invalid checkpoint/);
    db.exec("UPDATE run SET version='obsolete'");
    await assert.rejects(inspect(root, dir, run.runId), /Incompatible run/);
  } finally { db.close(); }
});

test('terminal checkpoint closes the commit gap; changed input requires review', async t => {
  const { root, put } = fixture(t);
  put('a.ts', '// TODO original');
  const run = await inspect(root);
  const db = new DatabaseSync(run.database);
  try {
    db.exec("UPDATE run SET status='RUNNING'");
    const restored = await inspect(root, undefined, run.runId);
    assert.deepEqual(restored.summary, run.summary);
    assert.deepEqual(restored.steps, []);
    db.exec("UPDATE run SET status='RUNNING'");
    put('a.ts', '// TODO changed');
    await assert.rejects(inspect(root, undefined, run.runId), /Reconciliation required/);
    assert.equal(status(join(root, '.aizen'), run.runId).status, 'RECONCILIATION_REQUIRED');
  } finally { db.close(); }
});

test('owner excludes concurrent resume and ledger reuses only matching completed operations', async t => {
  const { root } = fixture(t);
  const run = openRun(root);
  try {
    await assert.rejects(inspect(root, undefined, run.runId), /locked/);
    const id = { runId: run.runId, taskId: run.tasks.scout, type: 'scout.artifact' as const,
      revision: run.revision, input: 'a' };
    let calls = 0;
    let reuse = 0;
    const execute = async () => ++calls;
    const reused = () => { reuse++; };
    assert.equal(await operate(run.db, id, execute, reused), 1);
    assert.equal(await operate(run.db, id, execute, reused), 1);
    await assert.rejects(operate(run.db, { ...id, input: 'b' }, execute, reused), /UNIQUE/);
    assert.equal(calls, 1);
    assert.equal(reuse, 1);
  } finally { run.close(); }
});

for (const mode of ['before', 'after'] as const) {
  test(`kill owned process ${mode} effect; fresh process restores or quarantines without duplicate writes`, async t => {
    const { root } = fixture(t);
    const report = await demonstration(root, mode);
    assert.notEqual(report.originalPid, report.restartedPid);
    assert.equal(report.duplicates, 0);
    assert.equal(report.outcome, mode === 'before' ? 'COMPLETED' : 'RECONCILIATION_REQUIRED');
    assert.deepEqual(readdirSync(join(root, '.aizen')), []);
    const log = readFileSync(join(root, 'runs', 'recovery', `${report.runId}.jsonl`), 'utf8');
    assert.doesNotMatch(log, /fixture-only|sample\.ts|USERPROFILE/);
    assert.match(log, /PROCESS_INTERRUPTION_OBSERVED/);
    assert.match(log, mode === 'before' ? /RECOVERY_COMPLETED/ : /RECONCILIATION_REQUIRED/);
  });
}
