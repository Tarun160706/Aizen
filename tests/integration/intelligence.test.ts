import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from '../fixture.ts';
import { pilot } from '../../src/orchestration/intelligence.ts';
import { openQueue } from '../../src/persistence/intelligence.ts';
import { SonarError, type SonarReport } from '../../src/integrations/sonar/client.ts';
import type { Model } from '../../src/agents/reasoning.ts';

const head = 'b'.repeat(40);
const report: SonarReport = { revision: head, gate: 'OK', date: '2026-01-01', metrics: {}, issues: [] };
const sonar = async () => report;
const answer: Model = async request => {
  const data = JSON.parse(request.prompt.split('UNTRUSTED_DATA_JSON=')[1]!);
  if (request.stage === 'investigator') {
    return { output: { evidence: data.finding.evidence, citation: '1: [broken](missing.md)', rootCause: 'Missing target', confidence: 0.9,
      impact: 'Link broken', missingEvidence: 'None', approach: 'Update link', regressionTests: ['Check links'] },
      usage: { model_steps: 1 } };
  }
  assert.equal(data.verified.rootCause, 'Missing target');
  return { output: { summary: 'Update link', allowedFiles: data.finding.files, expectedBehavior: 'Link works',
    risk: 'LOW_RISK', regressionTests: ['Verify link'], verificationCommands: ['npm.cmd test'], rollback: 'Revert',
    impact: 'Restore navigation', humanReview: true } };
};

test('real Omega stages with fixture providers persist handoffs and deduplicate across reopen and revision changes', async t => {
  const { root, put } = fixture(t);
  put('README.md', '[broken](missing.md)');
  const calls: string[] = [];
  const model: Model = async request => {
    calls.push(request.stage);
    if (calls.length === 3) assert.match(request.prompt, /"previous":\{"evidence"/);
    return answer(request);
  };
  const options = { root, head, sonar, model };
  const first = await pilot(options);
  assert.equal(first.state, 'REVIEW_REQUIRED');
  assert.deepEqual(first.steps, ['input','repository_scout','sonar_scout','evidence_collection','ai_investigator',
    'ai_repair_planner','risk_evaluation','persistent_queue','final']);
  const queue = openQueue(root);
  try {
    const task = queue.load(first.taskId!)!;
    assert.equal(task.investigation?.rootCause, 'Missing target');
    assert.deepEqual(task.plan?.allowedFiles, ['README.md']);
    assert.equal(task.decision?.level, 'MEDIUM_RISK');
    assert.equal(queue.db.prepare('SELECT COUNT(*) AS n FROM omega_durable_task_journal').get()?.n, 7);
    assert.ok(queue.db.prepare('SELECT 1 FROM snapshots WHERE runId=?').get(first.runId));
    assert.match(String(queue.db.prepare("SELECT details FROM history WHERE event='MODEL_RESPONSE'").get()?.details), /model_steps/);
  } finally { queue.close(); }
  assert.equal((await pilot(options)).state, 'NO_PENDING_TASK');
  assert.deepEqual(calls, ['investigator','planner']);
  put('README.md', '[broken](missing.md)\nChanged context');
  const next = await pilot(options);
  assert.equal(next.taskId, first.taskId);
  assert.notEqual(next.revision, first.revision);
  assert.equal(next.state, 'REVIEW_REQUIRED');
  assert.equal(calls.length, 4);
  put('missing.md', 'Resolved');
  assert.equal((await pilot(options)).count, 0);
});

test('disabled reasoning leaves a task pending and a failed planner retry does not repeat the investigator', async t => {
  const { root, put } = fixture(t);
  put('README.md', '[broken](missing.md)');
  const dry = await pilot({ root, head, sonar });
  assert.equal(dry.state, 'DISCOVERED');
  assert.equal(dry.error, 'MODEL_UNAVAILABLE');
  const calls: string[] = [];
  const model: Model = async req => {
    calls.push(req.stage);
    if (calls.length === 2) throw new Error('offline');
    return answer(req);
  };
  assert.equal((await pilot({ root, head, sonar, model })).state, 'FAILED');
  const resumed = await pilot({ root, head, sonar, model, retry: true });
  assert.equal(resumed.state, 'REVIEW_REQUIRED');
  assert.deepEqual(calls, ['investigator','planner','planner']);
});

test('failed providers are explicit, not automatically retried or replaced by a fabricated plan', async t => {
  const { root, put } = fixture(t);
  put('README.md', '[broken](missing.md)');
  const failed = await pilot({ root, head, sonar, model: async () => { throw new Error('provider canary'); } });
  assert.equal(failed.state, 'FAILED');
  assert.equal(failed.error, 'MODEL_UNAVAILABLE');
  assert.equal((await pilot({ root, head, sonar, model: answer })).state, 'NO_PENDING_TASK');
  const bad = await pilot({ root, head, sonar, retry: true, model: async () => ({ output: {} }) });
  assert.equal(bad.error, 'INVALID_MODEL_OUTPUT');
  const queue = openQueue(root);
  try {
    const task = queue.active()[0]!;
    assert.equal(task.failures, 2);
    assert.equal(task.plan, undefined);
    assert.doesNotMatch(JSON.stringify(task), /provider canary/);
  } finally { queue.close(); }
});

test('empty, offline and stale Sonar scans never produce a passing gate or an invented model call', async t => {
  const { root } = fixture(t);
  let calls = 0;
  const model: Model = async () => { calls++; throw new Error(); };
  const empty = await pilot({ root, head, sonar, model });
  assert.equal(empty.count, 0);
  const offline = await pilot({ root, head, model, sonar: async () => { throw new SonarError('NETWORK'); } });
  assert.equal(offline.sonar, 'SONAR_NETWORK');
  const issue = { file: 'src/auth.ts', line: 1, severity: 'MAJOR', key: 'x', rule: 'ts:rule', message: 'fixture' };
  const withIssue = async () => ({ ...report, issues: [issue] });
  const stale = await pilot({ root, head: 'different', model, sonar: withIssue });
  assert.equal(stale.sonar, 'REVISION_MISMATCH');
  assert.equal(stale.count, 0);
  assert.equal((await pilot({ root, head, model, sonar: withIssue })).count, 1);
  const queue = openQueue(root);
  try { assert.equal(queue.active()[0]?.state, 'BLOCKED'); } finally { queue.close(); }
  assert.equal(calls, 0);
});
