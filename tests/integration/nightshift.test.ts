import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from '../fixture.ts';
import { nightshift } from '../../src/orchestration/nightshift.ts';
import { latest, ownership } from '../../src/persistence/shift.ts';
import { ProviderFailure } from '../../src/integrations/tirion/reasoner.ts';
import type { Model } from '../../src/agents/reasoning.ts';

const minute = 60_000;
function setup(root: string) {
  let at = Date.now();
  const advance = (ms: number) => { at += ms; };
  const calls: string[] = [];
  const model: Model = async request => {
    calls.push(request.stage);
    const data = JSON.parse(request.prompt.split('UNTRUSTED_DATA_JSON=')[1]!);
    advance(250);
    if (request.stage === 'investigator') return { output: { evidence: data.finding.evidence,
      rootCause: 'Missing local file', citation: '1: [broken](missing.md)', impact: 'Broken link',
      approach: 'Fix target', missingEvidence: 'None', regressionTests: ['Check reference'], confidence: 0.9 } };
    return { output: { summary: 'Correct link', allowedFiles: data.finding.files, expectedBehavior: 'Link resolves',
      risk: 'LOW_RISK', regressionTests: ['Check reference'], verificationCommands: ['npm.cmd test'],
      rollback: 'Revert', impact: 'Restore navigation', humanReview: true } };
  };
  const options = { root, duration: 25 * minute, limit: 12, resume: false, model,
    signal: new AbortController().signal, head: () => 'a'.repeat(40),
    clock: { time: () => at, wait: async (ms: number) => advance(ms) },
    sonar: async (revision: string) => {
      advance(50);
      return { revision, gate: 'OK', date: '2026-01-01', metrics: {}, issues: [] };
    } };
  return { options, calls, advance };
}

test('real Omega cycles on fixture clock deduplicate and publish incremental proposals, not repairs', async t => {
  const { root, put } = fixture(t);
  put('README.md', '[broken](missing.md)');
  const { options, calls } = setup(root);
  const state = await nightshift(options);
  assert.equal(state.status, 'COMPLETED');
  assert.equal(state.cycles, 4);
  assert.deepEqual(calls, ['investigator','planner']);
  assert.equal(state.ms.processing, 500);
  assert.equal(state.ms.monitoring, 200);
  assert.equal(Object.values(state.ms).reduce((a,b) => a+b), options.duration);
  assert.equal(readFileSync(join(root,'README.md'),'utf8'), '[broken](missing.md)');
  const base = join(root,'reports','nightshift',state.id);
  assert.equal(JSON.parse(readFileSync(`${base}.json`,'utf8')).repairsApplied, false);
  assert.match(readFileSync(`${base}.md`,'utf8'), /Correct link/);
  const events = readFileSync(join(root,'runs','nightshift',`${state.id}.jsonl`),'utf8');
  assert.equal(events.match(/REQUEST_RESERVED/g)?.length, 2);
  assert.doesNotMatch(events, /Correct link|README/);
  await assert.rejects(nightshift({ ...options, resume: true }), /NO_RESUMABLE_SHIFT/);
});

test('exclusive shift owner, durable quota, fixed deadline and actual recovery downtime', async t => {
  const { root, put } = fixture(t);
  put('README.md','[broken](missing.md)\n[second](other.md)');
  const { options, calls, advance } = setup(root);
  const lock = ownership(root);
  try { await assert.rejects(nightshift(options), /SHIFT_ACTIVE/); } finally { lock.close(); }
  const stop = new AbortController();
  const first = await nightshift({ ...options, limit: 2, signal: stop.signal, clock: { ...options.clock,
    wait: async () => stop.abort() } });
  assert.equal(first.status, 'PAUSED');
  assert.equal(latest(root)?.reserved, 2);
  await assert.rejects(nightshift(options), /RESUME_REQUIRED/);
  advance(3 * minute);
  const final = await nightshift({ ...options, resume: true });
  assert.equal(final.id, first.id);
  assert.equal(final.deadline, first.deadline);
  assert.equal(final.ms.downtime, 3 * minute);
  assert.equal(final.limit, 2);
  assert.equal(final.reserved, 2);
  assert.equal(final.degraded, 'REQUEST_LIMIT');
  assert.equal(calls.length, 2);
});

test('rate-limit cooldown continues monitoring and never spends a second request during backoff', async t => {
  const { root, put } = fixture(t);
  put('README.md','[broken](missing.md)');
  const { options } = setup(root);
  let calls = 0;
  const state = await nightshift({ ...options, model: async () => { calls++; throw new ProviderFailure('RATE_LIMITED'); } });
  assert.equal(calls, 1);
  assert.equal(state.cycles, 3);
  assert.equal(state.degraded, 'RATE_LIMITED');
  assert.equal(state.sonar, 'OK');
});
