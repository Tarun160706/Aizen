import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const object = (x) => x && typeof x === 'object' && !Array.isArray(x);
const count = (x) => Number.isSafeInteger(x) && x >= 0;
const activities = ['processing', 'monitoring', 'idle', 'downtime'];
const text = (x) => typeof x === 'string' && x.length <= 8192;
export function clean(x) {
  if (text(x))
    return /(?:bearer\s+|-----BEGIN .*PRIVATE KEY|(?:password|token|api[_-]?key|secret|authorization)\s*(?:["']\s*)?[:=]|gh[pousr]_|github_pat_|sk-[\w-]{15}|:\/\/[^/\s]+@|AKIA[A-Z0-9]{16})/i.test(
      x,
    )
      ? '[redacted]'
      : x;
  if (typeof x === 'boolean' || Number.isFinite(x)) return x;
  if (Array.isArray(x) && x.every(text)) return x.map(clean);
}
function pick(row, keys) {
  return Object.fromEntries(
    keys
      .split(' ')
      .map((k) => [k, clean(row[k])])
      .filter(([, v]) => v !== undefined),
  );
}
function task(t) {
  if (!object(t) || !text(t.id) || !text(t.state) || !object(t.finding) || !text(t.finding.evidence))
    throw Error();
  const result = pick(t, 'id state revision error');
  for (const [key, fields] of Object.entries({
    finding: 'category files severity confidence confirmed evidence verification',
    decision: 'level reasons',
    investigation: 'rootCause evidence citation impact confidence approach missingEvidence regressionTests',
    plan: 'summary allowedFiles expectedBehavior risk regressionTests verificationCommands rollback impact humanReview',
  })) {
    if (t[key] == null) continue;
    if (!object(t[key])) throw Error();
    result[key] = pick(t[key], fields);
    for (const [k, v] of Object.entries(result[key])) {
      const valid = ['files', 'reasons', 'allowedFiles', 'regressionTests', 'verificationCommands'].includes(
        k,
      )
        ? Array.isArray(v)
        : ['confirmed', 'humanReview'].includes(k)
          ? typeof v === 'boolean'
          : k === 'confidence'
            ? Number.isFinite(v) && v >= 0 && v <= 1
            : text(v);
      if (!valid) throw Error();
    }
  }
  if ((t.plan && !text(result.plan.summary)) || (t.investigation && !text(result.investigation.rootCause)))
    throw Error();
  return result;
}
function report(s, id) {
  if (
    s.id !== id ||
    !object(s.results) ||
    !activities.includes(s.activity) ||
    !['RUNNING', 'PAUSED', 'COMPLETED'].includes(s.status) ||
    !['started', 'deadline', 'updated', 'next', 'limit', 'reserved', 'cycles', 'failures'].every((k) =>
      count(s[k]),
    ) ||
    !activities.every((k) => count(s.ms[k])) ||
    !text(s.sonar) ||
    !text(s.degraded) ||
    s.started >= s.deadline ||
    s.updated < s.started ||
    s.updated > s.deadline ||
    s.deadline > 8640000000000000 ||
    !['count', 'issues'].every((k) => s[k] == null || count(s[k])) ||
    !['revision', 'analysed', 'analysisDate'].every((k) => s[k] == null || text(s[k]))
  )
    throw Error();
  return {
    ...pick(
      s,
      'id started deadline updated next status activity limit reserved cycles failures degraded sonar analysed issues analysisDate revision count',
    ),
    ms: pick(s.ms, activities.join(' ')),
    repairsApplied: typeof s.repairsApplied === 'boolean' ? s.repairsApplied : undefined,
    tasks: Object.values(s.results).map(task),
  };
}
function records(body, id, recovery = false) {
  const rows = [];
  for (const line of body.split('\n').slice(0, -1)) {
    try {
      const r = JSON.parse(line);
      if (!text(r.at) || !Number.isFinite(Date.parse(r.at)) || !text(r.event) || !/^[A-Z_]+$/.test(r.event))
        continue;
      if (recovery && r.childPid != null && !count(r.childPid)) continue;
      if (
        recovery
          ? r.runId !== id || !count(r.pid)
          : r.id !== id ||
            !activities.includes(r.activity) ||
            !count(r.cycles) ||
            !count(r.reserved) ||
            !text(r.degraded)
      )
        continue;
      rows.push(
        pick(
          r,
          recovery
            ? 'runId at event pid childPid checkpoint stage superstep signal completed interrupted barrier omegaId taskId'
            : 'id at event activity cycles reserved degraded task stage workflow revision outcome sonar issues analysed count risk',
        ),
      );
    } catch {
      /* Skip malformed lines independently. */
    }
  }
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
export function evidence(root, id) {
  if (id !== undefined && (typeof id !== 'string' || !uuid.test(id))) throw Error('Invalid shift identifier');
  function path(...parts) {
    let file = root;
    for (const part of parts) {
      file = join(file, part);
      if (lstatSync(file).isSymbolicLink()) throw Error();
    }
    return file;
  }
  function read(...parts) {
    const file = path(...parts);
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw Error();
    return readFileSync(file, 'utf8');
  }
  let previous,
    events = [],
    runs = [],
    expires = 0,
    snapshot;
  return () => {
    if (Date.now() < expires) return snapshot;
    expires = Date.now() + 2000;
    const warnings = [];
    try {
      // Pin a single unambiguous shift so refreshes never mix different runs.
      if (!id) {
        const files = readdirSync(path('reports', 'nightshift'))
          .filter(f => f.endsWith('.json') && uuid.test(f.slice(0, -5)));
        if (files.length === 1) id = files[0].slice(0, -5);
        if (files.length > 1) warnings.push('Multiple reports · set AIZEN_RUN_ID and restart');
      }
      if (!id) throw Error();
      previous = report(JSON.parse(read('reports', 'nightshift', `${id}.json`)), id);
    } catch {
      warnings.push(previous ? 'Report unavailable · last valid checkpoint' : 'No valid report available');
    }
    try {
      if (id) events = records(read('runs', 'nightshift', `${id}.jsonl`), id);
    } catch {
      warnings.push('Event log unavailable · results may be stale');
    }
    try {
      runs = readdirSync(path('runs', 'recovery'))
        .filter((f) => f.endsWith('.jsonl') && uuid.test(f.slice(0, -6)))
        .slice(0, 64)
        .flatMap((f) => {
          try {
            const rows = records(read('runs', 'recovery', f), f.slice(0, -6), true);
            return rows.length ? [rows] : [];
          } catch {
            return [];
          }
        })
        .sort((a, b) => b.length - a.length);
    } catch {
      warnings.push('Recovery logs unavailable');
    }
    return (snapshot = { report: previous, events, runs, warnings });
  };
}
