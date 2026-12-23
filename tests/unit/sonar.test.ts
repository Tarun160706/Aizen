import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sonar } from '../../src/integrations/sonar/client.ts';

const head = 'a'.repeat(40);
const project = 'Tarun160706_Aizen';
const analysis = { key: 'snapshot', date: '2026-01-01T00:00:00+0000', revision: head };
const issue = { key: 'issue', rule: 'typescript:S2871', severity: 'CRITICAL',
  component: `${project}:src/index.ts`, message: 'Use a comparator', line: 10 };

function fixture(issues: unknown[] = [], analyses: unknown[] = [analysis, analysis]): typeof fetch {
  return async input => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://sonarcloud.io');
    assert.equal(url.searchParams.get('branch'), 'main');
    switch (url.pathname) {
      case '/api/project_analyses/search': return Response.json({ analyses: [analyses.shift()] });
      case '/api/issues/search': {
        assert.equal(url.searchParams.get('resolved'), 'false');
        const p = Number(url.searchParams.get('p'));
        return Response.json({ paging: { pageIndex: p, pageSize: 100, total: issues.length },
          issues: issues.slice((p - 1) * 100, p * 100) });
      }
      case '/api/measures/component': return Response.json({ component: { key: project,
        measures: [{ metric: 'ncloc', value: '123' }] } });
      case '/api/qualitygates/project_status': return Response.json({ projectStatus: { status: 'OK' } });
      default: throw new Error('Unexpected endpoint');
    }
  };
}

test('Sonar empty results require a complete response and a passing gate requires the exact revision', async () => {
  assert.deepEqual(await sonar(head, fixture()), { gate: 'OK', date: analysis.date,
    revision: head, issues: [], metrics: { ncloc: '123' } });
  assert.equal((await sonar('unknown', fixture())).gate, 'REVISION_MISMATCH');
  await assert.rejects(sonar(head, fixture([], [{ ...analysis, revision: '' }])), /SONAR_UNKNOWN_REVISION/);
  await assert.rejects(sonar(head, fixture([], [analysis, { ...analysis, key: 'next' }])), /SONAR_ANALYSIS_CHANGED/);
});

test('Sonar collects all pages with validated paths, rule, severity and nullable line', async () => {
  const rows = Array.from({ length: 101 }, (_, i) => ({ ...issue, key: String(i), line: i === 100 ? null : 10 }));
  const result = await sonar(head, fixture(rows));
  assert.equal(result.issues.length, 101);
  assert.deepEqual(result.issues.at(-1), { key: '100', file: 'src/index.ts', severity: issue.severity,
    rule: issue.rule, line: null, message: issue.message });
  await assert.rejects(sonar(head, fixture([{ ...issue, component: `${project}:../outside.ts` }])), /SONAR_INVALID_RESPONSE/);
  await assert.rejects(sonar(head, fixture([issue, issue])), /SONAR_INVALID_RESPONSE/);
});

test('Sonar rejects invalid JSON, missing issue pages and inaccessible reports rather than inventing a zero', async () => {
  await assert.rejects(sonar(head, async () => new Response('not JSON')), /SONAR_INVALID_RESPONSE/);
  await assert.rejects(sonar(head, async () => Response.json({ analyses: [analysis] })), /SONAR_INVALID_RESPONSE/);
  await assert.rejects(sonar(head, async () => new Response(null, { status: 403 })), /SONAR_ACCESS_DENIED/);
});

test('Sonar network and timeout errors are bounded, classified and never expose raw errors', async () => {
  const delays: number[] = [];
  const wait = async (ms: number) => { delays.push(ms); };
  await assert.rejects(sonar(head, async () => { throw new TypeError('private canary'); }, wait),
    { message: 'SONAR_NETWORK' });
  assert.deepEqual(delays, [250, 500]);
  await assert.rejects(sonar(head, async () => { throw new DOMException('timeout', 'TimeoutError'); }, wait),
    { message: 'SONAR_TIMEOUT' });
});

test('Sonar respects Retry-After and refuses excessive waits', async () => {
  const fetchPage = fixture();
  let attempts = 0;
  const delays: number[] = [];
  const result = await sonar(head, async input => {
    if (++attempts === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '2' } });
    return fetchPage(input);
  }, async ms => { delays.push(ms); });
  assert.equal(result.gate, 'OK');
  assert.deepEqual(delays, [2000]);
  await assert.rejects(sonar(head, async () => new Response(null, {
    status: 429, headers: { 'Retry-After': '600' },
  })), /SONAR_RATE_LIMITED/);
});
