import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { narration } from '../../dashboard/voice.js';
import { dashboard } from '../../dashboard/server.js';
import { evidence } from '../../dashboard/evidence.js';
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

const active = '11111111-1111-4111-8111-111111111111';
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
  for (const path of ['/', '/style.css', '/polish.css', '/voice.js', '/app.js', '/views.js'])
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
test('auto-selects only an unambiguous report and keeps recovery available without a shift', t => {
  const f = fixture();
  t.after(f.remove);
  const pinned = evidence(f.root);
  assert.equal(pinned().report.id, active);
  const other = '22222222-2222-4222-8222-222222222222';
  writeFileSync(f.report.replace(active, other), JSON.stringify({ ...shift, id: other }));
  const ambiguous = evidence(f.root)();
  assert.equal(ambiguous.report, undefined);
  assert.equal(ambiguous.runs.length, 1);
  assert.match(ambiguous.warnings.join(' '), /AIZEN_RUN_ID/);
  assert.equal(evidence(f.root, other)().report.id, other);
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
  assert.match(b.html, /1 blocked/);
  assert.match(b.speech, /no repairs applied/);
  assert.match(explorer(s.tasks, false, [], 9), /only selected tasks are stored by fingerprint/);
  assert.match(explorer(events, true, []), /Collapse heartbeats/);
  assert.match(network(s, 3), /marker-end="url\(#bright\)"/);
  assert.doesNotMatch(quality({ ...q, issueDetails: [{ message: '<script>', line: 2 }] }), /<script>/);
});

test('briefing uses only local speech and supports pause, resume, stop and text fallback', () => {
  const states = [], actions = [];
  const update = state => states.push(state);
  narration({}, update).refresh();
  assert.equal(states.at(-1), 'unavailable');
  const voices = [{lang:'en-US', localService:false}];
  const host = { SpeechSynthesisUtterance: class {}, speechSynthesis: {
    getVoices: () => voices, speak: message => actions.push(message.voice),
    pause: () => actions.push('pause'), resume: () => actions.push('resume'), cancel: () => actions.push('stop'),
  }};
  const player = narration(host, update);
  player.control('play','private');
  assert.equal(actions.length, 0);
  voices.push({lang:'en-IN', localService:true});
  for (const key of ['play','pause','resume','stop']) player.control(key, 'handover');
  assert.deepEqual(actions, [voices[1],'pause','resume','stop']);
  assert.deepEqual(states.slice(-4), ['playing','paused','playing','idle']);
  host.speechSynthesis.getVoices = () => { throw Error('unsupported'); };
  player.refresh();
  assert.equal(states.at(-1), 'unavailable');
});
