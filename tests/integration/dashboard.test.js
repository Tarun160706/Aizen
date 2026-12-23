import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { dashboard } from '../../dashboard/server.js';
import { active, evidence } from '../../dashboard/evidence.js';
import {
  clock,
  mission,
  briefing,
  explorer,
  network,
  recovery,
  quality,
  time,
} from '../../dashboard/views.js';

const shift = {
  id: active,
  started: 0,
  deadline: 21600000,
  updated: 3600000,
  next: 4000000,
  activity: 'idle',
  status: 'RUNNING',
  cycles: 2,
  failures: 0,
  limit: 2,
  reserved: 2,
  sonar: 'OK',
  analysed: 'a'.repeat(40),
  degraded: 'REQUEST_LIMIT',
  repairsApplied: false,
  ms: { processing: 5000, idle: 3595000, monitoring: 0, downtime: 0 },
  privateToken: 'never-send',
  results: {
    one: {
      id: 'task',
      state: 'BLOCKED',
      finding: {
        category: 'worker',
        confirmed: false,
        evidence: '<img onerror=alert(1)>',
        verification: 'password=never-send',
      },
      plan: { humanReview: true, summary: 'Check tests', rollback: 'Revert tests' },
    },
  },
};
const event = {
  at: new Date(0).toISOString(),
  id: active,
  activity: 'idle',
  event: 'HEARTBEAT',
  cycles: 2,
  reserved: 2,
  degraded: 'REQUEST_LIMIT',
};
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'aizen-dashboard-'));
  for (const dir of ['reports/nightshift', 'runs/nightshift', 'runs/recovery'])
    mkdirSync(join(root, dir), { recursive: true });
  const report = join(root, 'reports/nightshift', active + '.json');
  const log = join(root, 'runs/nightshift', active + '.jsonl');
  const replay = join(root, 'runs/recovery', active + '.jsonl');
  const raw = JSON.stringify(shift);
  writeFileSync(report, raw);
  writeFileSync(log, `not json\n{}\n${JSON.stringify(event)}\n${JSON.stringify(event)}`);
  writeFileSync(
    replay,
    JSON.stringify({ runId: active, at: event.at, pid: 123, event: 'RECONCILIATION_REQUIRED' }) + '\n',
  );
  return { root, report, log, raw, remove: () => rmSync(root, { recursive: true, force: true }) };
}
test('loopback server exposes only sanitized GET resources and leaves evidence unchanged', async (t) => {
  const f = fixture();
  t.after(f.remove);
  let calls = 0;
  const server = dashboard(f.root, active, async () => {
    calls++;
    throw Error('offline');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/', '/style.css', '/app.js', '/views.js'])
    assert.equal((await fetch(url + path)).status, 200);
  for (const path of [
    '/api/report?path=.env',
    '/api/%2e%2e%2f.env',
    '/api/../.git/HEAD',
    '/.aizen/shift.sqlite',
    '/server.js',
  ])
    assert.equal((await fetch(url + path)).status, 404);
  for (const method of ['POST', 'PUT', 'DELETE', 'HEAD'])
    assert.equal((await fetch(url + '/api/report', { method })).status, 405);
  const get = async (path) => (await (await fetch(url + '/api/' + path)).json()).data;
  const s = await get('report');
  assert.doesNotMatch(JSON.stringify(s), /never-send/);
  assert.equal((await get('tasks')).length, 1);
  assert.equal((await get('overview')).tasks, undefined);
  assert.equal((await get('events')).length, 1);
  assert.match(recovery(await get('recovery'), 0, 0, false), /Reconciliation quarantine/);
  assert.notEqual((await get('quality')).gate, 'OK');
  await get('quality');
  assert.equal(calls, 1);
  assert.equal(readFileSync(f.report, 'utf8'), f.raw);
  assert.throws(() => evidence(f.root, '../shift'));
});
test('missing or invalid snapshots fail closed; retain valid data through concurrent writes', (t) => {
  const f = fixture();
  t.after(f.remove);
  t.mock.timers.enable({ apis: ['Date'], now: 5000 });
  const read = evidence(f.root);
  assert.equal(read().report.cycles, 2);
  for (const raw of ['{', JSON.stringify({ ...shift, ms: {} }), JSON.stringify({ ...shift, id: 'other' })]) {
    writeFileSync(f.report, raw);
    t.mock.timers.tick(3000);
    assert.equal(read().report.cycles, 2);
    assert.ok(read().warnings.length);
    assert.equal(evidence(f.root)().report, undefined);
  }
  rmSync(f.report);
  rmSync(f.log);
  assert.equal(evidence(f.root)().events.length, 0);
});
test('clock, proposals, escaped details, architecture, quality and briefing', (t) => {
  const f = fixture();
  t.after(f.remove);
  const { report: s, events } = evidence(f.root)();
  assert.deepEqual(clock(s, 10800000), { elapsed: 10800000, left: 10800000, percent: 50 });
  assert.equal(clock(s, 30000000).left, 0);
  assert.match(time(0), /05:30:00 IST/);
  const q = { gate: 'Unavailable', source: 'Shift report' };
  assert.match(mission(s, q, events), /Model request budget reached/);
  const html = explorer(s.tasks, false, []);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /Hypothesis/);
  assert.match(html, /Revert tests/);
  assert.match(explorer(events, true, []), /Auto-scroll/);
  assert.match(network(s, 0), /Architecture view/);
  assert.match(quality(q), /Unavailable/);
  const b = briefing(s, q, events);
  assert.match(b.summary, /Proposals only/);
  assert.match(b.summary, /In progress/);
  assert.match(b.html, /Sanitized JSON/);
});
