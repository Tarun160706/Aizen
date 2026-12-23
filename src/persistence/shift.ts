import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Task } from './intelligence.ts';

export type Activity = 'processing' | 'monitoring' | 'idle' | 'downtime';
export type Shift = {
  id: string; started: number; deadline: number; updated: number; next: number; cooldown: number;
  status: 'RUNNING' | 'PAUSED' | 'COMPLETED'; activity: Activity; ms: Record<Activity, number>;
  completedEvidence: Record<string, string>;
  limit: number; reserved: number; cycles: number; failures: number; degraded: string;
  sonar: string; analysed?: string; issues?: number; analysisDate?: string; revision?: string; count?: number;
  results: Record<string, Pick<Task, 'id' | 'state' | 'revision' | 'decision' | 'error' | 'investigation' | 'plan' | 'finding'>>;
};

function path(root: string) { return join(root, '.aizen', 'shift.sqlite'); }
export function latest(root: string): Shift | undefined {
  if (!existsSync(path(root))) return undefined;
  const db = new DatabaseSync(path(root), { readOnly: true });
  try {
    const row = db.prepare('SELECT payload FROM shifts ORDER BY rowid DESC LIMIT 1').get();
    return row ? JSON.parse(String(row.payload)) : undefined;
  } finally { db.close(); }
}

export function ownership(root: string) {
  mkdirSync(join(root, '.aizen'), { recursive: true });
  const lock = new DatabaseSync(`${path(root)}.owner`);
  try { lock.exec('BEGIN IMMEDIATE'); return lock; }
  catch { lock.close(); throw new Error('SHIFT_ACTIVE'); }
}

export function begin(root: string, time: number, duration: number, limit: number, resume: boolean) {
  const db = new DatabaseSync(path(root));
  try {
    db.exec('CREATE TABLE IF NOT EXISTS shifts(id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    const previous = latest(root);
    if (resume && (!previous || previous.status === 'COMPLETED')) throw new Error('NO_RESUMABLE_SHIFT');
    if (!resume && previous && previous.status !== 'COMPLETED') throw new Error('RESUME_REQUIRED');
    const state: Shift = resume && previous ? previous : {
      id: randomUUID(), started: time, updated: time, deadline: time + duration, next: time, cooldown: 0,
      status: 'RUNNING', activity: 'monitoring', ms: { processing: 0, monitoring: 0, idle: 0, downtime: 0 },
      completedEvidence: {}, limit, reserved: 0, cycles: 0, failures: 0, degraded: '', sonar: 'NOT_CHECKED', results: {},
    };
    if (resume) state.activity = 'downtime';
    state.status = 'RUNNING';
    const dir = join(root, 'runs', 'nightshift');
    mkdirSync(dir, { recursive: true });
    function checkpoint(at: number, activity: Activity, event: string, details: object = {}) {
      const until = Math.min(at, state.deadline);
      state.ms[state.activity] += Math.max(0, until - state.updated);
      state.updated = Math.max(state.updated, until);
      state.activity = activity;
      db.prepare('INSERT INTO shifts VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload')
        .run(state.id, JSON.stringify(state));
      const row = { at: new Date(at).toISOString(), id: state.id, event, activity, reserved: state.reserved,
        cycles: state.cycles, degraded: state.degraded, ...details };
      appendFileSync(join(dir, `${state.id}.jsonl`), JSON.stringify(row) + '\n', { flush: true });
    }
    return { state, checkpoint, close: () => db.close() };
  } catch (error) { db.close(); throw error; }
}

export function summary(s: Shift) {
  const tasks = Object.values(s.results);
  return [`AIZEN ${s.id} · ${s.status} · ${s.activity}`, `Start ${new Date(s.started).toISOString()} · deadline ${new Date(s.deadline).toISOString()}`,
    `Checkpoint ${new Date(s.updated).toISOString()} · cycles ${s.cycles} · model reservations ${s.reserved}/${s.limit}`,
    `Sonar ${s.sonar} · unresolved ${s.issues ?? 'unknown'} · analysed ${s.analysed ?? 'unknown'}`,
    `Findings ${s.count ?? 'unknown'} · plans ${tasks.filter(t => t.plan).length} · degradation ${s.degraded || 'none'}`,
    Object.entries(s.ms).map(([key, value]) => `${key} ${(value / 1000).toFixed(1)}s`).join(' · ')].join('\n');
}

export function report(root: string, state: Shift) {
  const dir = join(root, 'reports', 'nightshift');
  mkdirSync(dir, { recursive: true });
  const base = join(dir, state.id);
  const entries = Object.values(state.results).map(task => {
    const detail = JSON.stringify({ evidence: task.finding.evidence, rootCause: task.investigation?.rootCause,
      proposal: task.plan?.summary, tests: task.plan?.regressionTests, reasons: task.decision?.reasons, error: task.error });
    return `### ${task.id.slice(0, 12)} · ${task.state} · ${task.decision?.level ?? 'unrated'}\n\n    ${detail}`;
  });
  const markdown = `# Morning report — proposals only; no repairs applied\n\n${summary(state).replaceAll('\n','  \n')}\n\n${entries.join('\n\n')}\n`;
  for (const [suffix, body] of [['md', markdown], ['json', JSON.stringify({ ...state, repairsApplied: false }, null, 2)]] as const) {
    const file = `${base}.${suffix}`;
    writeFileSync(`${file}.tmp`, body, { flush: true });
    renameSync(`${file}.tmp`, file);
  }
}
