import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { inspect } from '../../src/orchestration/inspection.ts';
import { openRun } from '../../src/persistence/run.ts';
import { fixture } from '../fixture.ts';

test('Omega passes actual Scout output and persists step evidence without source content', async t => {
  const { root, put } = fixture(t);
  put('confidential-name.ts', '// FIXME provider-response-canary');
  const run = await inspect(root);
  assert.deepEqual(run.steps.map(s => s.nodeId), ['input', 'scout', 'investigator', 'final']);
  assert.deepEqual(run.steps[2]?.input, run.steps[1]?.output);
  assert.equal(run.summary.findings[0]?.severity, 'medium');
  const text = readFileSync(run.log, 'utf8');
  assert.doesNotMatch(text, /provider-response-canary|confidential-name/);
  const events = text.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(events.map(e => e.status), ['running', 'started', 'completed', 'started', 'completed', 'succeeded']);
  assert.equal(new Set(events.filter(e => e.taskId).map(e => e.taskId)).size, 2);
  let elapsed = 0;
  for (const e of events) {
    assert.equal(e.runId, run.runId);
    assert.equal(new Date(e.at).toISOString(), e.at);
    assert.ok(e.elapsedMs >= elapsed);
    elapsed = e.elapsedMs;
  }
  const db = new DatabaseSync(run.database, { readOnly: true });
  try {
    const rows = db.prepare('SELECT payload FROM checkpoints ORDER BY seq').all();
    assert.ok(rows.some(row => JSON.parse(String(row.payload)).nextNodeIds.includes('investigator')));
    assert.deepEqual(db.prepare('SELECT payload FROM events ORDER BY seq').all().map(r => JSON.parse(String(r.payload))), events);
  } finally { db.close(); }
  assert.notEqual((await inspect(root)).runId, run.runId);
});

test('rejects invalid root and propagates storage failures', async t => {
  const { root, put } = fixture(t);
  await assert.rejects(inspect(''), TypeError);
  put('not-a-directory');
  await assert.rejects(inspect(root, join(root, 'not-a-directory')), { code: 'EEXIST' });
});

test('failure records identify the task without arbitrary error text', t => {
  const { root } = fixture(t);
  const run = openRun(root);
  run.step('scout', 'started');
  run.fail('scout');
  run.close();
  const [start, failure] = readFileSync(run.log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(failure.taskId, start.taskId);
  assert.equal(failure.error, 'INSPECTION_FAILED');
});
